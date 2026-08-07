import { StateGraph, START, END } from '@langchain/langgraph';
import { PlatformStateAnnotation } from './state';
import { logger } from '../infra/logger/pino.logger';

import { classifierNode } from './classifier/classifier.node';
import { plannerNode as detPlannerNode } from './deterministic/planner.node';
import { executorNode as detExecutorNode } from './deterministic/executor.node';
import { reasonNode as reactReasonNode } from './react/reason.node';
import { actionNode as reactActionNode } from './react/action.node';
import { summarizerNode, clarificationNode } from './shared/shared.nodes';

import { GuardEngine } from './guard';
import { ApprovalRepository } from '../infra/db/repositories/approval.repository';
import { TaskEventRepository } from '../infra/db/repositories/task_event.repository';

// Real Guard Node for ReAct Autonomous Agent
const reactGuardNode = async (state: typeof PlatformStateAnnotation.State): Promise<Partial<typeof PlatformStateAnnotation.State>> => {
  logger.info({ taskId: state.taskId }, 'Running reactGuard node');
  
  const lastMessage = state.messages[state.messages.length - 1];
  
  // Only evaluate AI messages with tool calls
  const hasToolCalls = lastMessage && lastMessage._getType() === 'ai' &&
                       (lastMessage as any).tool_calls &&
                       Array.isArray((lastMessage as any).tool_calls) &&
                       (lastMessage as any).tool_calls.length > 0;

  if (!hasToolCalls) {
     return {};
  }
  
  const toolCalls = (lastMessage as any).tool_calls || [];
  let requiresApprovalState = false;
  
  for (const toolCall of toolCalls) {
    const [system, toolName] = toolCall.name.split('__');
    if (!system || !toolName) continue;
    
    // Look up tool metadata from state to check requires_approval explicitly
    const toolDescriptor = state.availableTools?.find(t => `${t.system}__${t.name}` === toolCall.name);
    const requiresApproval = toolDescriptor?.requiresApproval ?? false;

    const riskLevel = GuardEngine.evaluateRisk(system, toolName, toolCall.args);
    
    if (requiresApproval || riskLevel !== 'LOW') {
      logger.warn({ taskId: state.taskId, tool: toolCall.name, riskLevel }, 'Guard triggered HITL approval');
      requiresApprovalState = true;
      
      // 1. Create Approval Record
      await ApprovalRepository.create({
        tenantId: state.tenantId,
        taskId: state.taskId,
        triggerNode: 'reactGuard',
        triggerTool: toolCall.name,
        riskLevel: requiresApproval ? 'HIGH' : riskLevel, // Force HIGH risk if tool explicitly requires approval
        guardReason: requiresApproval ? `Tool ${toolCall.name} explicitly requires human approval` : `Risk level ${riskLevel} detected for automated tool execution`,
        requestedArgs: toolCall.args,
        snapshotState: state
      });
      
      // 2. Emit Task Event
      await TaskEventRepository.create(
        state.tenantId,
        state.taskId,
        'hitl_requested',
        { tool: toolCall.name, riskLevel }
      );
    }
  }

  // 3. Suspend Graph Execution if ANY tool requires approval
  if (requiresApprovalState) {
    return { requiresApproval: true };
  }

  return { requiresApproval: false };
};

// Edge routing functions
function confidenceRouter(state: typeof PlatformStateAnnotation.State) {
  if (state.executionMode === 'deterministic' && state.classifierConfidence >= 0.9) {
    return 'detPlanner';
  } else if (state.executionMode === 'autonomous' || state.classifierConfidence < 0.9 && state.classifierConfidence >= 0.3) {
    return 'reactReason';
  } else {
    return 'clarification';
  }
}

function detRouter(state: typeof PlatformStateAnnotation.State) {
  if (state.requiresApproval) {
    return '__end__'; // HITL Suspend
  }
  
  // Need to be careful here, currentStepIndex has already been incremented
  // by detExecutor if the tool execution succeeded.
  if (state.currentStepIndex >= state.steps.length) {
    return 'summarizer';
  }
  return 'detExecutor';
}

function reactRouter(state: typeof PlatformStateAnnotation.State) {
  if (state.requiresApproval) {
    return '__end__'; // HITL Suspend
  }
  
  const lastMessage = state.messages[state.messages.length - 1];
  
  // LangChain standardizes tool calls on AIMessage under the `.tool_calls` property.
  // We must explicitly check if the property exists and has elements.
  const hasToolCalls = lastMessage && lastMessage._getType() === 'ai' &&
                       (lastMessage as any).tool_calls &&
                       Array.isArray((lastMessage as any).tool_calls) &&
                       (lastMessage as any).tool_calls.length > 0;

  logger.info({
    taskId: state.taskId,
    lastMessageType: lastMessage?._getType(),
    hasToolCalls,
    toolCalls: (lastMessage as any)?.tool_calls,
    iteration: state.iteration
  }, 'reactRouter evaluating next step');

  // If the LLM didn't return any tool calls, it means it has finished its reasoning and generated a final response
  if (!hasToolCalls) {
    return 'summarizer';
  }

  // Safety net: force finish if iteration count gets too high to prevent infinite loops
  if (state.iteration >= 5) {
    logger.warn({ taskId: state.taskId }, 'ReAct max iterations reached (5), forcing summarizer');
    return 'summarizer';
  }
  
  // Otherwise, there are tool calls to execute
  return 'reactAction';
}

import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import { DatabasePool } from '../infra/db/pg-pool';

// Initialize the PostgresSaver with our existing connection pool
const checkpointer = new PostgresSaver(DatabasePool.getInstance());

// We must call setup() to ensure tables exist if they don't,
// though we typically want to handle this via migrations.
// In a real production setup you might skip setup() and rely on migrations.
// For now, we'll let it setup its own tables in the same DB.
checkpointer.setup().catch(err => {
    logger.error({ err }, 'Failed to setup PostgresSaver checkpointer');
});

export function createGraph() {
  const workflow = new StateGraph(PlatformStateAnnotation)
    // Add nodes
    .addNode('classifier', classifierNode)
    .addNode('detPlanner', detPlannerNode)
    .addNode('detExecutor', detExecutorNode)
    .addNode('reactReason', reactReasonNode)
    .addNode('reactGuard', reactGuardNode)
    .addNode('reactAction', reactActionNode)
    .addNode('summarizer', summarizerNode)
    .addNode('clarification', clarificationNode)

    // Add edges
    .addEdge(START, 'classifier')
    .addConditionalEdges('classifier', confidenceRouter, {
      detPlanner: 'detPlanner',
      reactReason: 'reactReason',
      clarification: 'clarification'
    })
    
    // Deterministic flow
    .addEdge('detPlanner', 'detExecutor')
    .addConditionalEdges('detExecutor', detRouter, {
      summarizer: 'summarizer',
      detExecutor: 'detExecutor',
      __end__: END
    })

    // Autonomous flow (simplified)
    .addEdge('reactReason', 'reactGuard')
    .addConditionalEdges('reactGuard', reactRouter, {
      reactAction: 'reactAction',
      summarizer: 'summarizer',
      __end__: END
    })
    .addEdge('reactAction', 'reactReason')

    // Ending branches
    .addEdge('summarizer', END)
    .addEdge('clarification', END);

  return workflow.compile({ checkpointer: checkpointer });
}

let engineInstance: ReturnType<typeof createGraph>;

export function getEngine() {
  if (!engineInstance) {
    engineInstance = createGraph();
  }
  return engineInstance;
}
