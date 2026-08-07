import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { logger } from '../../infra/logger/pino.logger';
import { TaskRepository } from '../../infra/db/repositories/task.repository';
import { TaskEventRepository } from '../../infra/db/repositories/task_event.repository';
import { AgentProfileRepository } from '../../infra/db/repositories/agent_profile.repository';
import { McpToolRepository } from '../../infra/db/repositories/mcp_tool.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { getEngine } from '../../agent/graph';

export async function taskRoutes(fastify: FastifyInstance) {
  
  // POST /api/v1/tasks - Submit a new task
  fastify.post('/', async (req: FastifyRequest<{ Body: { tenantId: string, goal: string, sessionId?: string, parentTaskId?: string, agentProfileId?: string, taskType?: string } }>, reply: FastifyReply) => {
    const { tenantId, goal, sessionId, parentTaskId, agentProfileId, taskType } = req.body;
    logger.info({ tenantId, goal, sessionId, parentTaskId, agentProfileId, taskType }, 'Received new task submission');
    
    if (!tenantId || !goal) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'tenantId and goal are required');
    }

    // 1. Create DB Record
    const resolvedTaskType = taskType || (sessionId ? 'CHAT' : 'BACKGROUND');
    const taskRecord = await TaskRepository.create(tenantId, goal, sessionId, parentTaskId, agentProfileId, resolvedTaskType);

    // 2. Fetch Agent Profile Context (if specified)
    let systemPrompt = "You are a helpful OpsNexus AI assistant. Use the provided tools to solve the user's request.";
    let allowedTools: any[] = [];
    
    if (agentProfileId) {
      const profile = await AgentProfileRepository.findById(agentProfileId, tenantId);
      if (!profile) {
        throw new DomainException(ErrorCode.VALIDATION_ERROR, `Agent Profile ${agentProfileId} not found`);
      }
      systemPrompt = profile.systemPrompt;
      
      if (profile.allowedMcpSystems && profile.allowedMcpSystems.length > 0) {
        allowedTools = await McpToolRepository.findActiveToolsBySystems(profile.allowedMcpSystems);
      } else {
        allowedTools = await McpToolRepository.findActiveTools();
      }
    } else {
      allowedTools = await McpToolRepository.findActiveTools();
    }
    
    // 2. Async Trigger Agent Graph (Fire & Forget for accepted request)
    // Wrap in setImmediate or a worker queue in real production.
    setImmediate(async () => {
      try {
        await TaskRepository.update(taskRecord.id, { status: 'RUNNING', startedAt: new Date() });
        
        // Construct message history
        let messages: any[] = [];
        
        // 1. Prepend System Prompt for Agent Identity and Rules
        messages.push(new SystemMessage(systemPrompt));

        // 2. Load historical tasks in session
        if (sessionId) {
            const previousTasks = await TaskRepository.findBySessionId(sessionId);
            // Filter to include all tasks up to the current parent to form a valid chain
            // Simple logic for now: just take all previous completed tasks in the session
            for (const prev of previousTasks) {
                if (prev.id !== taskRecord.id && prev.status === 'completed') {
                    messages.push(new HumanMessage(prev.goal));
                    // Reconstruct AI's final answer or output as an AIMessage if available
                    if (prev.result && Array.isArray(prev.result)) {
                        // Just push the last AI message from the previous task's result
                        const lastMsg = prev.result[prev.result.length - 1];
                        if (lastMsg && lastMsg.type === 'ai') {
                             // Assuming the format stored in result matches langchain message serializations somewhat
                             // A more robust implementation would use langchain's map_stored_messages to load them properly
                             messages.push({ role: 'ai', content: typeof lastMsg.content === 'string' ? lastMsg.content : JSON.stringify(lastMsg.content) });
                        }
                    } else if (prev.result) {
                        messages.push({ role: 'ai', content: typeof prev.result === 'string' ? prev.result : JSON.stringify(prev.result) });
                    }
                }
            }
        }
        // Finally add the current user request
        messages.push(new HumanMessage(goal));

        // Initialize State for LangGraph
        const initialState = {
          taskId: taskRecord.id,
          tenantId: tenantId,
          messages: messages,
          executionMode: 'unclassified' as const,
          classifierConfidence: 0,
          matchedSopId: null,
          steps: [],
          currentStepIndex: 0,
          contextMap: { inputs: { goal }, steps: {} },
          // Inject actual available tools from the database (filtered by profile if present)
          availableTools: allowedTools,
          iteration: 0,
          requiresApproval: false,
          executionTrace: [],
          globalErrorCount: 0
        };

        // Call actual compiled LangGraph
        const graph = getEngine();
        
        await TaskEventRepository.create(tenantId, taskRecord.id, 'started', { goal }, 'system');

        // Asynchronous fire & forget execution
        // Use sessionId as thread_id if available to maintain conversational context, otherwise fallback to taskId
        const threadId = sessionId || taskRecord.id;
        graph.invoke(initialState as any, { configurable: { thread_id: threadId } })
          .then(async (finalState: any) => {
             // Check if it was suspended for approval
             if (finalState.requiresApproval) {
               logger.info({ taskId: taskRecord.id }, 'Agent workflow suspended for human approval');
               await TaskRepository.update(taskRecord.id, {
                 status: 'SUSPENDED',
                 requiresApproval: true,
                 contextSnapshot: {
                   ...finalState.contextMap,
                   executionTrace: finalState.executionTrace
                 },
                 iterationCount: finalState.iteration,
               });
             } else {
               logger.info({ taskId: taskRecord.id }, 'Agent workflow completed successfully');
               await TaskEventRepository.create(tenantId, taskRecord.id, 'completed', { output: finalState.messages }, 'system');
               await TaskRepository.update(taskRecord.id, {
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
             }
          })
          .catch(async (err: any) => {
             // If NodeInterrupt is thrown, it bubbles up here unless LangGraph catches it internally based on graph state
             if (err.name === 'NodeInterrupt' || err.message?.includes('Approval required')) {
               logger.info({ taskId: taskRecord.id }, 'Agent workflow suspended (NodeInterrupt) for human approval');
               // Note: We don't have access to finalState here, but the DB record is already marked RUNNING,
               // and the approval record was written by Guard. We just need to mark the task as SUSPENDED.
               await TaskRepository.update(taskRecord.id, {
                 status: 'SUSPENDED',
                 requiresApproval: true
               });
             } else {
               logger.error({ err, taskId: taskRecord.id }, 'Agent workflow failed mid-execution');
               await TaskEventRepository.create(tenantId, taskRecord.id, 'failed', { error: err.message }, 'system');
               await TaskRepository.update(taskRecord.id, { status: 'FAILED', result: { error: err.message }, completedAt: new Date() });
             }
          });

        logger.info({ taskId: taskRecord.id }, 'Agent workflow triggered');

      } catch (err: any) {
        logger.error({ err, taskId: taskRecord.id }, 'Failed to execute agent workflow');
        await TaskRepository.update(taskRecord.id, { status: 'FAILED', result: { error: err.message } });
      }
    });
    
    return reply.code(202).send({ taskId: taskRecord.id, status: 'PENDING' });
  });

  // GET /api/v1/tasks - Get all tasks
  fastify.get('/', async (req: FastifyRequest<{ Querystring: { taskType?: string } }>, reply: FastifyReply) => {
    const { taskType } = req.query;
    const tasks = await TaskRepository.findAll(taskType);
    return { tasks };
  });

  // GET /api/v1/tasks/:taskId - Query task status
  fastify.get('/:taskId', async (req: FastifyRequest<{ Params: { taskId: string }, Querystring: { tenantId: string } }>, reply: FastifyReply) => {
    const { taskId } = req.params;
    const { tenantId } = req.query;

    if (!tenantId) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'tenantId is required as query param');
    }

    const task = await TaskRepository.findById(taskId, tenantId);
    if (!task) {
      throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, `Task ${taskId} not found`);
    }

    return reply.code(200).send(task);
  });

  // Note: /tasks/:taskId/resume has been DEPRECATED in favor of the new independent 
  // /approvals/:approvalId/decide endpoint which handles multi-action concurrency properly.
  // We keep it returning a 400 error as a tombstone so frontend devs know it changed.
  fastify.post('/:taskId/resume', async () => {
    throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Deprecated. Use POST /api/v1/approvals/:approvalId/decide instead.');
  });
}
