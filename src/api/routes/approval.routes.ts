import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { ApprovalRepository } from '../../infra/db/repositories/approval.repository';
import { TaskRunRepository } from '../../infra/db/repositories/task_run.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';
import { logger } from '../../infra/logger/pino.logger';
import { getTaskEngine } from '../../agent/task-graph';

export async function approvalRoutes(fastify: FastifyInstance) {
  // GET /api/v1/approvals - Get all approvals (pending, approved, rejected)
  fastify.get('/', async (req: FastifyRequest, reply: FastifyReply) => {
    const approvals = await ApprovalRepository.findAllWithTaskInfo();
    return { approvals };
  });

  // POST /api/v1/approvals/:approvalId/decide - Approve/Reject specific action
  fastify.post('/:approvalId/decide', async (req: FastifyRequest<{ Params: { approvalId: string }, Body: { tenantId: string, approved: boolean, reason?: string } }>, reply: FastifyReply) => {
    const { approvalId } = req.params;
    const { tenantId, approved, reason } = req.body;
    
    if (!tenantId) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'tenantId is required');
    }

    logger.info({ approvalId, approved }, 'Received task action approval decision');
    
    // 1. Get the approval record
    const approval = await ApprovalRepository.findByIdAndTenant(approvalId, tenantId);
    
    if (!approval) {
      throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, `Approval ${approvalId} not found`);
    }

    if (approval.status !== 'pending') {
      return { message: 'Approval already processed', approvalId, status: approval.status };
    }

    const taskId = approval.taskId || approval.task_id; // in approvals this points to task_run_id actually (or task_id renamed in DB)
    // To prevent any name confusion: in migrations/029 task_id in approvals RENAME to task_run_id. Let's make sure we query task_run.
    const taskRunId = approval.taskId || approval.task_run_id || approval.task_id;
    const taskRun = await TaskRunRepository.findById(taskRunId, tenantId);
    
    if (!taskRun) {
      throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, `Associated Task Run ${taskRunId} not found`);
    }

    // 2. Update the Approval record
    await ApprovalRepository.updateStatus(approvalId, approved ? 'approved' : 'rejected', '', reason);

    // 3. Check for remaining pending approvals for this specific task
    const pendingCount = await ApprovalRepository.countPendingByTaskId(taskRunId);

    const graph = getTaskEngine();
    // In a multi-turn conversation, the thread_id is the taskRunId to maintain execution state.
    const threadId = taskRunId;
    const config = { configurable: { thread_id: threadId } };

    // 4. Handle Decision Logic
    if (!approved) {
      // If ANY action is rejected, the whole task fails immediately.
      // We mark any remaining pending approvals for this task as rejected as well.
      if (pendingCount > 0) {
        await ApprovalRepository.rejectPendingByTaskId(taskRunId, 'Auto-rejected due to sibling action rejection');
      }
      
      const { TaskEventRepository } = require('../../infra/db/repositories/task_event.repository');
      // Use 'hitl_resolved' or 'failed' to comply with database check constraint:
      // check constraint only permits defined event_types. 'hitl_resolved' matches approval resolution.
      await TaskEventRepository.create(tenantId, taskRunId, 'hitl_resolved', {
        approvalId,
        approved: false,
        triggerNode: approval.trigger_node,
        triggerTool: approval.trigger_tool,
        reason
      }, 'system');

      await TaskRunRepository.update(taskRunId, tenantId, {
        status: 'failed',
        finalOutput: JSON.stringify({ error: 'Action rejected by human', rejectedTool: approval.trigger_tool, reason }),
        completedAt: new Date()
      });
      
      // Update Agent Graph state to reflect the rejection to keep it in sync and clean for subsequent turns/logs
      const triggerNode = approval.trigger_node || "executor";
      try {
        await graph.updateState(config, {
          requiresApproval: false,
          pendingApproval: false,
          errors: [...(taskRun.contextSnapshot?.errors || []), `Action tool rejection: ${reason || 'Rejected by Human'}`]
        }, triggerNode as any);
      } catch (graphErr) {
        logger.error({ graphErr, taskRunId }, 'Failed to update agent graph state on rejection');
      }

      logger.info({ taskRunId, approvalId }, 'Task Run failed due to action rejection');
      return { message: 'Action rejected, task run failed', taskRunId, approvalId };
    }
    
    if (approved && pendingCount === 0) {
      // All actions approved! Resume the agent.
      if (taskRun.status === 'suspended') {
        logger.info({ taskRunId }, 'All pending approvals cleared, resuming agent task run');
        
        const { TaskEventRepository } = require('../../infra/db/repositories/task_event.repository');
        await TaskEventRepository.create(tenantId, taskRunId, 'resumed', { approvalId }, 'system');
        
        // Dynamically figure out which node triggered the approval so we update state from the correct node
        const triggerNode = approval.trigger_node || "executor";
        await graph.updateState(config, { requiresApproval: false, pendingApproval: false }, triggerNode as any);
        
        setImmediate(() => {
          graph.invoke(null, config)
            .then(async (finalState: any) => {
               logger.info({ taskRunId }, 'Agent workflow resumed and completed successfully');
               await TaskRunRepository.update(taskRunId, tenantId, {
                 status: 'completed',
                 finalOutput: JSON.stringify(finalState.messages),
                 completedAt: new Date(),
                 contextSnapshot: finalState.context,
                 iterationCount: finalState.iteration,
                 errorCount: finalState.globalErrorCount
               });
            })
            .catch(async (err: any) => {
               logger.error({ err, taskRunId }, 'Resumed agent workflow failed');
               await TaskRunRepository.update(taskRunId, tenantId, {
                 status: 'failed',
                 finalOutput: JSON.stringify({ error: err.message }),
                 completedAt: new Date()
               });
            });
        });
        
        await TaskRunRepository.update(taskRunId, tenantId, { status: 'running' });
      }
      return { message: 'Approval registered, task run resumed', taskRunId, approvalId };
    }

    // Approved, but there are still other pending approvals for this task.
    logger.info({ taskId, remainingPending: pendingCount }, 'Action approved, waiting for remaining pending actions');
    return { message: 'Approval registered, waiting for sibling approvals', taskId, approvalId, remainingPending: pendingCount };
  });
}
