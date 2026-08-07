import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { ApprovalRepository } from '../../infra/db/repositories/approval.repository';
import { TaskRepository } from '../../infra/db/repositories/task.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';
import { logger } from '../../infra/logger/pino.logger';
import { getEngine } from '../../agent/graph';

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

    const taskId = approval.task_id;
    const task = await TaskRepository.findById(taskId, tenantId);
    
    if (!task) {
      throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, `Associated Task ${taskId} not found`);
    }

    // 2. Update the Approval record
    await ApprovalRepository.updateStatus(approvalId, approved ? 'approved' : 'rejected', 'system_user', reason);

    // 3. Check for remaining pending approvals for this specific task
    const pendingCount = await ApprovalRepository.countPendingByTaskId(taskId);

    const graph = getEngine();
    // In a multi-turn conversation, the thread_id might be the sessionId if we're doing conversational memory.
    // However, currently task.session_id is not available on opsn_approvals directly.
    // Let's get it from the task object we just loaded.
    const threadId = task.sessionId || taskId;
    const config = { configurable: { thread_id: threadId } };

    // 4. Handle Decision Logic
    if (!approved) {
      // If ANY action is rejected, the whole task fails immediately.
      // We mark any remaining pending approvals for this task as rejected as well.
      if (pendingCount > 0) {
        await ApprovalRepository.rejectPendingByTaskId(taskId, 'Auto-rejected due to sibling action rejection');
      }
      
      await TaskRepository.update(taskId, {
        requiresApproval: false,
        status: 'FAILED',
        result: { error: 'Action rejected by human', rejectedTool: approval.trigger_tool, reason },
        completedAt: new Date()
      });
      
      logger.info({ taskId, approvalId }, 'Task failed due to action rejection');
      return { message: 'Action rejected, task failed', taskId, approvalId };
    }
    
    if (approved && pendingCount === 0) {
      // All actions approved! Resume the agent.
      // IMPORTANT: Only resume if the task is currently suspended. It might have failed from another process.
      if (task.status === 'suspended' || task.status === 'SUSPENDED') {
        logger.info({ taskId }, 'All pending approvals cleared, resuming agent task');
        
        const { TaskEventRepository } = require('../../infra/db/repositories/task_event.repository');
        await TaskEventRepository.create(tenantId, taskId, 'resumed', { approvalId }, 'system');
        
        // Dynamically figure out which node triggered the approval so we update state from the correct node
        const triggerNode = approval.trigger_node || "reactGuard";
        await graph.updateState(config, { requiresApproval: false }, triggerNode as any);
        
        setImmediate(() => {
          graph.invoke(null, config)
            .then(async (finalState: any) => {
               logger.info({ taskId }, 'Agent workflow resumed and completed successfully');
               await TaskRepository.update(taskId, {
                 status: 'COMPLETED',
                 result: finalState.messages,
                 completedAt: new Date(),
                 contextSnapshot: {
                   ...finalState.contextMap,
                   executionTrace: finalState.executionTrace
                 },
                 iterationCount: finalState.iteration,
                 errorCount: finalState.globalErrorCount
               });
            })
            .catch(async (err: any) => {
               logger.error({ err, taskId }, 'Agent workflow failed after resume');
               await TaskRepository.update(taskId, { status: 'FAILED', result: { error: err.message }, completedAt: new Date() });
            });
        });
        
        await TaskRepository.update(taskId, { requiresApproval: false, status: 'RUNNING' });
      }
      return { message: 'Approval registered, task resumed', taskId, approvalId };
    }

    // Approved, but there are still other pending approvals for this task.
    logger.info({ taskId, remainingPending: pendingCount }, 'Action approved, waiting for remaining pending actions');
    return { message: 'Approval registered, waiting for sibling approvals', taskId, approvalId, remainingPending: pendingCount };
  });
}
