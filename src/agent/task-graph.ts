import { StateGraph, START, END } from '@langchain/langgraph';
import { TaskStateAnnotation, TaskState, ISopStep } from './state';
import { logger } from '../infra/logger/pino.logger';
import { LlmProviderFactory } from '../infra/llm/factory';
import { SystemMessage, HumanMessage, AIMessage, ToolMessage, BaseMessage } from '@langchain/core/messages';
import { SopRepository } from '../infra/db/repositories/sop.repository';
import { loadYamlPrompt, safeParseJson } from '../core/utils';
import { TaskRepository } from '../infra/db/repositories/task.repository';
import { TaskEventRepository } from '../infra/db/repositories/task_event.repository';
import { TraceRepository } from '../infra/db/repositories/trace.repository';
import { ApprovalRepository } from '../infra/db/repositories/approval.repository';
import { LlmCallLogRepository } from '../infra/db/repositories/llm_call_log.repository';
import { McpToolRepository } from '../infra/db/repositories/mcp_tool.repository';
import { DatabasePool } from '../infra/db/pg-pool';
import { resolver } from '../core/resolver/variable.resolver';
import { McpClientPool } from '../mcp/client-pool';
import { GuardEngine } from './guard';

// ── Task-Engine Nodes ──

// 1. Planner Node (planner)
export async function taskPlannerNode(state: typeof TaskStateAnnotation.State): Promise<Partial<typeof TaskStateAnnotation.State>> {
  const taskId = state.taskId;
  const definitionId = state.definitionId;
  const seq = state.traceSeq;

  logger.info({ taskId, definitionId }, 'Running taskPlannerNode');

  if (!definitionId) {
    logger.warn({ taskId }, 'No SOP template matched, setting planType to autonomous');
    
    await TraceRepository.create({
      tenantId: state.tenantId,
      taskId: taskId,
      seq: seq,
      tracePhase: 'task',
      executionMode: 'autonomous',
      traceType: 'step_transition',
      nodeName: 'planner',
      status: 'success',
      resultSummary: 'No definition ID found. Routing completely autonomously.'
    });

    return {
      planType: 'autonomous',
      traceSeq: seq + 1
    };
  }

  try {
    const template = await SopRepository.findById(definitionId);
    if (!template) {
      logger.error({ taskId, definitionId }, 'SOP template not found, fallback to autonomous');
      return {
        planType: 'autonomous',
        traceSeq: seq + 1
      };
    }

    const stepsList: ISopStep[] = (template.steps || []).map((s: any, idx: number) => ({
      id: s.id || `s${idx}`,
      type: s.type || 'mcp_action',
      prompt: s.prompt,
      output_schema: s.output_schema,
      system: s.system,
      action: s.action,
      params: s.params || {},
      status: 'PENDING',
      retryCount: 0
    }));

    await TraceRepository.create({
      tenantId: state.tenantId,
      taskId: taskId,
      seq: seq,
      tracePhase: 'task',
      executionMode: 'deterministic',
      traceType: 'step_transition',
      nodeName: 'planner',
      status: 'success',
      resultSummary: `Loaded ${stepsList.length} SOP template steps under deterministic plan`
    });

    return {
      planType: 'deterministic',
      steps: stepsList,
      currentStepIndex: 0,
      traceSeq: seq + 1
    };
  } catch (err: any) {
    logger.error({ taskId, err }, 'Planner Node error');
    return {
      planType: 'autonomous',
      traceSeq: seq + 1
    };
  }
}

// 2. Deterministic Executor Node (executor)
export async function deterministicExecutorNode(state: typeof TaskStateAnnotation.State): Promise<Partial<typeof TaskStateAnnotation.State>> {
  const taskId = state.taskId;
  const idx = state.currentStepIndex;
  const steps = state.steps || [];
  const seq = state.traceSeq;

  logger.info({ taskId, stepIndex: idx }, 'Running deterministicExecutorNode');

  if (idx < 0 || idx >= steps.length) {
    return { traceSeq: seq };
  }

  const step = steps[idx];
  const runtimeContext = { inputs: state.context || {}, steps: state.context?.steps || {} };
  const resolvedParams = resolver.resolveObject(step.params || {}, runtimeContext as any);

  let resolvedPrompt = step.prompt;
  if (step.type === 'llm_action' && step.prompt) {
    resolvedPrompt = resolver.resolveString(step.prompt, runtimeContext as any);
  }

  const riskSystem = step.system || (step.type === 'llm_action' ? 'llm' : '');
  const riskAction = step.action || (step.type === 'llm_action' ? 'llm_action' : '');
  const riskParams = step.type === 'llm_action' ? { prompt: resolvedPrompt } : resolvedParams;

  // Guard risk assessment
  let toolRequiresApproval = false;
  if (step.type !== 'llm_action' && step.system && step.action) {
    try {
      const activeTools = await McpToolRepository.findActiveTools();
      const toolDef = activeTools.find(t => t.system === step.system && t.name === step.action);
      if (toolDef?.requiresApproval) {
        toolRequiresApproval = true;
      }
    } catch (err) {
      logger.error({ err }, 'Failed active tools lookup');
    }
  }

  const forceApproval = step.status === 'PENDING' && toolRequiresApproval;
  const riskLevel = GuardEngine.evaluateRisk(riskSystem, riskAction, riskParams, forceApproval ? { forceApproval: true } : undefined);

  let isAlreadyApproved = false;
  if (state.requiresApproval === false && (toolRequiresApproval || riskLevel !== 'LOW')) {
    const latestApprovalResult = await DatabasePool.query(
      `SELECT status FROM opsn_approvals WHERE task_run_id = $1 AND trigger_step_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [taskId, step.id]
    );
    if (latestApprovalResult.rows[0]?.status === 'approved') {
      isAlreadyApproved = true;
    }
  }

  if (!isAlreadyApproved && (toolRequiresApproval || riskLevel !== 'LOW')) {
    logger.warn({ taskId, stepId: step.id }, 'HITL Approval requested');

    await ApprovalRepository.create({
      tenantId: state.tenantId,
      taskId: taskId,
      triggerNode: 'executor',
      triggerStepId: step.id,
      triggerTool: `${riskSystem}__${riskAction}`,
      riskLevel: toolRequiresApproval ? 'HIGH' : riskLevel,
      guardReason: toolRequiresApproval ? 'Tool explicitly requires human approval' : 'Automated safety intercept',
      requestedArgs: riskParams,
      snapshotState: state
    });

    await TaskEventRepository.create(state.tenantId, taskId, 'hitl_requested', { stepId: step.id }, 'system');

    await TraceRepository.create({
      tenantId: state.tenantId,
      taskId: taskId,
      seq: seq,
      tracePhase: 'task',
      executionMode: 'deterministic',
      traceType: 'approval_gate',
      nodeName: 'executor',
      status: 'running',
      resultSummary: 'Suspended for pending HITL Approval'
    });

    return {
      requiresApproval: true,
      pendingApproval: true,
      traceSeq: seq + 1
    };
  }

  // Execute Step (MCP Tool or LLM Action)
  const startTime = Date.now();

  try {
    let result: any;
    if (step.type === 'llm_action') {
      logger.info({ taskId }, 'Executing LLM Action for SOP Step');
      const llm = LlmProviderFactory.create();
      const response = await llm.invoke([
        new HumanMessage(resolvedPrompt || '')
      ]);
      result = safeParseJson(response.content.toString());
    } else {
      const pool = McpClientPool.getInstance();
      result = await pool.executeTool(step.system, step.action, resolvedParams);
    }
    const resultText = JSON.stringify(result);

    await TraceRepository.create({
      tenantId: state.tenantId,
      taskId: taskId,
      seq: seq,
      tracePhase: 'task',
      executionMode: 'deterministic',
      traceType: 'tool_call',
      nodeName: 'executor',
      systemName: riskSystem,
      toolName: riskAction,
      toolArgs: riskParams,
      status: 'success',
      resultSummary: resultText.substring(0, 500)
    });

    // Update context
    const updatedSteps = { ...state.context.steps, [step.id]: { output: result } };
    const nextSteps = [...state.steps];
    nextSteps[idx] = { ...step, status: 'SUCCESS' };

    return {
      steps: nextSteps,
      currentStepIndex: idx + 1,
      context: { ...state.context, steps: updatedSteps },
      traceSeq: seq + 1
    };
  } catch (err: any) {
    logger.error({ taskId, step: step.id, err }, 'Executor step execution failed');

    await TraceRepository.create({
      tenantId: state.tenantId,
      taskId: taskId,
      seq: seq,
      tracePhase: 'task',
      executionMode: 'deterministic',
      traceType: 'tool_call',
      nodeName: 'executor',
      systemName: riskSystem,
      toolName: riskAction,
      toolArgs: riskParams,
      status: 'failed',
      errorMessage: err.message
    });

    const nextSteps = [...state.steps];
    nextSteps[idx] = { ...step, status: 'FAILED', error: err.message };

    return {
      steps: nextSteps,
      currentStepIndex: idx + 1,
      globalErrorCount: state.globalErrorCount + 1,
      errors: [err.message],
      traceSeq: seq + 1
    };
  }
}

// 3. Reason Node (autonomous_reason)
export async function autonomousReasonNode(state: typeof TaskStateAnnotation.State): Promise<Partial<typeof TaskStateAnnotation.State>> {
  logger.info({ taskId: state.taskId }, 'Running autonomousReasonNode');
  const seq = state.traceSeq;

  const toolsFormatted = state.availableTools.map(t => ({
    type: 'function' as const,
    function: {
      name: `${t.system}__${t.name}`,
      description: t.description,
      parameters: t.inputSchema
    }
  }));

  const llm = LlmProviderFactory.create();
  let modelWithTools = llm as any;
  if (toolsFormatted.length > 0) {
    modelWithTools = (llm as any).bindTools?.(toolsFormatted) || (llm as any).bind?.({ tools: toolsFormatted }) || llm;
  }

  const startTime = Date.now();
  try {
    const response = await modelWithTools.invoke(state.messages);
    const duration = Date.now() - startTime;

    const llmCallId = await LlmCallLogRepository.create({
      tenantId: state.tenantId,
      taskId: state.taskId,
      nodeName: 'autonomous_reason',
      provider: 'openai',
      model: (llm as any).model || 'unknown',
      callType: 'chat',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationMs: duration,
      status: 'success'
    });

    const thought = response.additional_kwargs?.refusal || response.content.toString() || 'Executing Task Engine autonomous reasoning...';

    await TraceRepository.create({
      tenantId: state.tenantId,
      taskId: state.taskId,
      llmCallId,
      seq: seq,
      tracePhase: 'task',
      executionMode: 'autonomous',
      traceType: 'agent_reasoning',
      nodeName: 'autonomous_reason',
      thought: typeof thought === 'string' ? thought : JSON.stringify(thought),
      status: 'success'
    });

    return {
      messages: [response],
      iteration: state.iteration + 1,
      traceSeq: seq + 1
    };
  } catch (err: any) {
    logger.error({ taskId: state.taskId, err }, 'autonomousReasonNode failed');
    throw err;
  }
}

// 4. Action Node (autonomous_action)
export async function autonomousActionNode(state: typeof TaskStateAnnotation.State): Promise<Partial<typeof TaskStateAnnotation.State>> {
  logger.info({ taskId: state.taskId }, 'Running autonomousActionNode');
  const seq = state.traceSeq;
  const lastMessage = state.messages[state.messages.length - 1] as any;
  const toolCalls = lastMessage.tool_calls || [];
  const results: BaseMessage[] = [];

  const pool = McpClientPool.getInstance();

  for (const toolCall of toolCalls) {
    const [system, toolName] = toolCall.name.split('__');
    if (!system || !toolName) continue;

    // Check approvals / risk evaluation
    let toolRequiresApproval = false;
    try {
      const toolDescriptor = state.availableTools?.find(t => `${t.system}__${t.name}` === toolCall.name);
      toolRequiresApproval = toolDescriptor?.requiresApproval ?? false;
    } catch (err) {
      logger.error({ err }, 'Could not identify tool descriptors');
    }

    const riskLevel = GuardEngine.evaluateRisk(system, toolName, toolCall.args);
    
    let isAlreadyApproved = false;
    if (state.requiresApproval === false && (toolRequiresApproval || riskLevel !== 'LOW')) {
      const latestApprovalResult = await DatabasePool.query(
        `SELECT status FROM opsn_approvals WHERE task_run_id = $1 AND trigger_tool = $2 ORDER BY created_at DESC LIMIT 1`,
        [state.taskId, toolCall.name]
      );
      if (latestApprovalResult.rows[0]?.status === 'approved') {
        isAlreadyApproved = true;
      }
    }

    if (!isAlreadyApproved && (toolRequiresApproval || riskLevel !== 'LOW')) {
      logger.warn({ taskId: state.taskId, tool: toolCall.name }, 'Autonomous tool call triggers Approval intercept');
      
      await ApprovalRepository.create({
        tenantId: state.tenantId,
        taskId: state.taskId,
        triggerNode: 'autonomous_action',
        triggerTool: toolCall.name,
        riskLevel: toolRequiresApproval ? 'HIGH' : riskLevel,
        guardReason: toolRequiresApproval ? 'Tool explicitly requires human approval' : 'Automated safety intercept',
        requestedArgs: toolCall.args,
        snapshotState: state
      });

      await TaskEventRepository.create(state.tenantId, state.taskId, 'hitl_requested', { tool: toolCall.name, riskLevel }, 'system');

      await TraceRepository.create({
        tenantId: state.tenantId,
        taskId: state.taskId,
        seq: seq,
        tracePhase: 'task',
        executionMode: 'autonomous',
        traceType: 'approval_gate',
        nodeName: 'autonomous_action',
        status: 'running',
        resultSummary: 'Suspended pending action approval'
      });

      return {
        requiresApproval: true,
        pendingApproval: true,
        traceSeq: seq + 1
      };
    }

    try {
      const result = await pool.executeTool(system, toolName, toolCall.args);
      const resultText = JSON.stringify(result);

      await TraceRepository.create({
        tenantId: state.tenantId,
        taskId: state.taskId,
        seq: seq,
        tracePhase: 'task',
        executionMode: 'autonomous',
        traceType: 'tool_call',
        nodeName: 'autonomous_action',
        systemName: system,
        toolName: toolName,
        toolArgs: toolCall.args,
        status: 'success',
        resultSummary: resultText.substring(0, 500)
      });

      results.push(new ToolMessage({
        content: resultText,
        tool_call_id: toolCall.id,
        name: toolCall.name
      }));
    } catch (err: any) {
      logger.error({ taskId: state.taskId, toolCall: toolCall.name, err }, 'Autonomous tool execution failed');

      await TraceRepository.create({
        tenantId: state.tenantId,
        taskId: state.taskId,
        seq: seq,
        tracePhase: 'task',
        executionMode: 'autonomous',
        traceType: 'tool_call',
        nodeName: 'autonomous_action',
        systemName: system,
        toolName: toolName,
        toolArgs: toolCall.args,
        status: 'failed',
        errorMessage: err.message
      });

      results.push(new ToolMessage({
        content: `Error executing tool: ${err.message}`,
        tool_call_id: toolCall.id,
        name: toolCall.name
      }));
    }
  }

  return {
    messages: results,
    traceSeq: seq + 1
  };
}

// ── Edge Routers ──

function taskTypeRouter(state: TaskState) {
  if (state.planType === 'deterministic') {
    return 'executor';
  } else {
    return 'autonomous_reason';
  }
}

function deterministicRouter(state: TaskState) {
  if (state.requiresApproval) {
    return '__end__';
  }

  if (state.currentStepIndex >= state.steps.length) {
    return '__end__';
  }
  return 'executor';
}

function autonomousRouter(state: TaskState) {
  if (state.requiresApproval) {
    return '__end__';
  }

  const lastMessage = state.messages[state.messages.length - 1];
  const hasToolCalls = lastMessage && lastMessage._getType() === 'ai' &&
                       (lastMessage as any).tool_calls &&
                       Array.isArray((lastMessage as any).tool_calls) &&
                       (lastMessage as any).tool_calls.length > 0;

  if (!hasToolCalls) {
    return '__end__';
  }

  if (state.iteration >= 5) {
    logger.warn({ taskId: state.taskId }, 'Autonomous task ReAct max iterations reached (5), ending.');
    return '__end__';
  }

  return 'autonomous_action';
}

// ── Graph Compiler ──

import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';

const checkpointer = new PostgresSaver(DatabasePool.getInstance());
checkpointer.setup().catch(err => {
  logger.error({ err }, 'Failed to setup PostgresSaver checkpointer in Task-Engine');
});

export function createTaskGraph() {
  const workflow = new StateGraph(TaskStateAnnotation)
    .addNode('planner', taskPlannerNode)
    .addNode('executor', deterministicExecutorNode)
    .addNode('autonomous_reason', autonomousReasonNode)
    .addNode('autonomous_action', autonomousActionNode)

    .addEdge(START, 'planner')
    .addConditionalEdges('planner', taskTypeRouter, {
      executor: 'executor',
      autonomous_reason: 'autonomous_reason'
    })

    .addConditionalEdges('executor', deterministicRouter, {
      executor: 'executor',
      __end__: END
    })

    .addConditionalEdges('autonomous_reason', autonomousRouter, {
      autonomous_action: 'autonomous_action',
      __end__: END
    })
    .addEdge('autonomous_action', 'autonomous_reason');

  return workflow.compile({ checkpointer });
}

let taskEngineInstance: ReturnType<typeof createTaskGraph>;

export function getTaskEngine() {
  if (!taskEngineInstance) {
    taskEngineInstance = createTaskGraph();
  }
  return taskEngineInstance;
}
