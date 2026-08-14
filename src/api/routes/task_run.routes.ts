import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { logger } from '../../infra/logger/pino.logger';
import { TaskRunRepository } from '../../infra/db/repositories/task_run.repository';
import { TaskEventRepository } from '../../infra/db/repositories/task_event.repository';
import { TraceRepository } from '../../infra/db/repositories/trace.repository';
import { AgentRepository } from '../../infra/db/repositories/agent.repository';
import { McpToolRepository } from '../../infra/db/repositories/mcp_tool.repository';
import { TaskRepository } from '../../infra/db/repositories/task.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { getTaskEngine } from '../../agent/task-graph';
import { getSingleTenantId } from '../../core/utils';

export async function taskRunRoutes(fastify: FastifyInstance) {
  
  // POST /api/v1/task-runs - Submit a new task run execution
  fastify.post('/', async (req: FastifyRequest<{ Body: { tenantId: string, taskId: string, parentRunId?: string, agentId?: string, origin?: 'chat' | 'manual' | 'schedule' | 'api' } }>, reply: FastifyReply) => {
    const { tenantId, taskId, parentRunId, agentId, origin } = req.body;
    logger.info({ tenantId, taskId, parentRunId, agentId, origin }, 'Received new task run submission');
    
    if (!tenantId || !taskId) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'tenantId and taskId are required');
    }

    const taskRecord = await TaskRepository.findById(taskId, tenantId);
    if (!taskRecord) {
      throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, `Task ${taskId} not found`);
    }

    const resolvedGoal = taskRecord.objective;
    const defaultInputs = taskRecord.defaultInputs || {};
    const sopTemplateId = taskRecord.sopTemplateId;

    // 1. Create DB Record in opsn_task_runs
    const resolvedOrigin = origin || 'manual';
    const runRecord = await TaskRunRepository.create({
      tenantId,
      userInput: resolvedGoal,
      parentRunId,
      agentId,
      taskId,
      sopTemplateId,
      origin: resolvedOrigin,
      status: 'pending',
      executionMode: 'deterministic'
    });

    // 2. Fetch Agent Profile Context (if specified)
    let systemPrompt = "You are a helpful OpsNexus AI assistant. Use the provided tools to solve the user's request.";
    let allowedTools: any[] = [];
    
    if (agentId) {
      const agent = await AgentRepository.findById(agentId, tenantId);
      if (agent) {
        systemPrompt = agent.systemPrompt;
        if (agent.allowedMcpSystems && Array.isArray(agent.allowedMcpSystems) && agent.allowedMcpSystems.length > 0) {
          allowedTools = await McpToolRepository.findActiveToolsBySystems(agent.allowedMcpSystems);
        }
      }
    }
    if (!allowedTools || allowedTools.length === 0) {
      allowedTools = await McpToolRepository.findActiveTools();
    } 
    
    // 3. Async Trigger Agent Graph (Fire & Forget for accepted request)
    setImmediate(async () => {
      try {
        await TaskRunRepository.update(runRecord.id, tenantId, { status: 'running', startedAt: new Date() });
        
        let messages: any[] = [
          new SystemMessage(systemPrompt),
          new HumanMessage(resolvedGoal)
        ];

        // Initialize State for LangGraph
        const initialState = {
          taskId: runRecord.id, // mapped as runRecord.id to maintain state connection inside engine
          tenantId: tenantId,
          definitionId: sopTemplateId || null,
          origin: resolvedOrigin,
          planType: 'deterministic',
          steps: [],
          currentStepIndex: 0,
          context: { goal: resolvedGoal, ...defaultInputs },
          messages: messages,
          availableTools: allowedTools,
          iteration: 0,
          pendingApproval: false,
          requiresApproval: false,
          errors: [],
          globalErrorCount: 0,
          traceSeq: 1
        };

        const graph = getTaskEngine();
        await TaskEventRepository.create(tenantId, runRecord.id, 'started', { goal: resolvedGoal, ...defaultInputs }, 'system');

        graph.invoke(initialState, { configurable: { thread_id: runRecord.id } })
          .then(async (finalState: any) => {
             if (finalState.requiresApproval) {
               logger.info({ taskRunId: runRecord.id }, 'Agent workflow suspended for human approval');
               await TaskRunRepository.update(runRecord.id, tenantId, {
                 status: 'suspended',
                 contextSnapshot: finalState.context,
                 iterationCount: finalState.iteration,
               });
             } else {
               logger.info({ taskRunId: runRecord.id }, 'Agent workflow completed successfully');
               await TaskEventRepository.create(tenantId, runRecord.id, 'completed', { output: finalState.messages }, 'system');
               await TaskRunRepository.update(runRecord.id, tenantId, {
                 status: 'completed',
                 finalOutput: JSON.stringify(finalState.messages),
                 completedAt: new Date(),
                 contextSnapshot: finalState.context,
                 iterationCount: finalState.iteration,
               });
             }
          })
          .catch(async (err: any) => {
             logger.error({ err, taskRunId: runRecord.id }, 'Error during agent execution invoke');
             await TaskEventRepository.create(tenantId, runRecord.id, 'failed', { error: err.message }, 'system');
             await TaskRunRepository.update(runRecord.id, tenantId, {
               status: 'failed',
               finalOutput: JSON.stringify({ error: err.message }),
               completedAt: new Date()
             });
          });

      } catch (err: any) {
        logger.error({ err, taskRunId: runRecord.id }, 'Failed to execute agent workflow');
        await TaskRunRepository.update(runRecord.id, tenantId, { 
          status: 'failed', 
          finalOutput: JSON.stringify({ error: err.message }) 
        });
      }
    });

    // Accept request immediately
    reply.status(202).send({
      message: 'Task execution started',
      taskRunId: runRecord.id,
      status: runRecord.status
    });
  });

  // GET /api/v1/task-runs - List task runs
  fastify.get('/', async (req: FastifyRequest<{ Querystring: { tenantId?: string } }>) => {
    const tenantId = getSingleTenantId(req.query.tenantId, 'default');
    const runs = await TaskRunRepository.list(tenantId);
    return { runs };
  });

  // GET /api/v1/task-runs/:id - Get a specific task run
  fastify.get('/:id', async (req: FastifyRequest<{ Params: { id: string }, Querystring: { tenantId?: string } }>, reply: FastifyReply) => {
    const { id } = req.params;
    const tenantId = getSingleTenantId(req.query.tenantId, 'default');

    const run = await TaskRunRepository.findById(id, tenantId);
    if (!run) {
      throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, 'Task run not found');
    }

    const events = await TaskEventRepository.findByTaskId(id); // mapped directly to the taskRunId
    const traces = await TraceRepository.findByTaskRunId(id);

    // Prepare contextSnapshot with executionTrace to align with frontend types
    const contextSnapshot = {
      ...(run.contextSnapshot || {}),
      executionTrace: traces
    };

    return {
      ...run,
      contextSnapshot,
      events
    };
  });
}
