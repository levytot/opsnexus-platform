import { StateGraph, START, END } from '@langchain/langgraph';
import { ChatStateAnnotation, ChatState } from './state';
import { logger } from '../infra/logger/pino.logger';
import { LlmProviderFactory } from '../infra/llm/factory';
import { SystemMessage, HumanMessage, AIMessage, ToolMessage, BaseMessage } from '@langchain/core/messages';
import { SopRepository } from '../infra/db/repositories/sop.repository';
import { loadYamlPrompt, safeParseJson } from '../core/utils';
import { ChatRepository } from '../infra/db/repositories/chat.repository';
import { TaskRepository } from '../infra/db/repositories/task.repository';
import { TaskRunRepository } from '../infra/db/repositories/task_run.repository';
import { TaskEventRepository } from '../infra/db/repositories/task_event.repository';
import { TraceRepository } from '../infra/db/repositories/trace.repository';
import { LlmCallLogRepository } from '../infra/db/repositories/llm_call_log.repository';
import { McpClientPool } from '../mcp/client-pool';
import { GuardEngine } from './guard';

// ── Chat-Engine Nodes ──

// 1. Intent recognition Node (intent_recognizer)
export async function intentRecognizerNode(state: typeof ChatStateAnnotation.State): Promise<Partial<typeof ChatStateAnnotation.State>> {
  logger.info({ chatId: state.chatId }, 'Running intentRecognizerNode');
  
  const lastMessage = state.messages.length > 0 ? state.messages[state.messages.length - 1].content.toString() : '';
  const seq = state.traceSeq;

  // Try matching active SOP trigger patterns first
  try {
    const activeSops = await SopRepository.findAllActive();
    for (const sop of activeSops) {
      if (sop.trigger_patterns && Array.isArray(sop.trigger_patterns)) {
        for (const pattern of sop.trigger_patterns) {
          const regex = new RegExp(pattern, 'i');
          if (regex.test(lastMessage)) {
            logger.info({ chatId: state.chatId, matchedSopId: sop.id }, 'Intent Matched SOP Template by regex');
            
            await TraceRepository.create({
              tenantId: state.tenantId,
              chatId: state.chatId,
              seq: seq,
              tracePhase: 'chat',
              traceType: 'intent_classify',
              nodeName: 'intent_recognizer',
              status: 'success',
              resultSummary: `Regex match triggered SOP template "${sop.name}"`
            });

            return {
              intentDetected: 'SOP_TRIGGERED',
              matchedDefinitionId: sop.id,
              traceSeq: seq + 1
            };
          }
        }
      }
    }
  } catch (err: any) {
    logger.error({ chatId: state.chatId, err }, 'SOP Regex match failed');
  }

  // Fallback to LLM Intent recognition
  const llm = LlmProviderFactory.create();
  const availableToolsList = state.availableTools && state.availableTools.length > 0
    ? state.availableTools.map(t => `- ${t.system}__${t.name}: ${t.description}`).join('\n')
    : 'No tools available.';

  let classificationPrompt = '';
  try {
    classificationPrompt = loadYamlPrompt('classification-prompt.yaml', { availableToolsList });
  } catch (yamlErr) {
    classificationPrompt = 'Classify if the request is deterministic workflow matching a SOP (DETERMINISTIC) or informational (INFORMATIONAL). Return JSON with "category" and "confidence".';
  }

  const startTime = Date.now();
  try {
    const response = await llm.invoke([
      new SystemMessage(classificationPrompt),
      new HumanMessage(lastMessage)
    ]);
    const duration = Date.now() - startTime;

    // Log LLM call deep details
    const llmCallId = await LlmCallLogRepository.create({
      tenantId: state.tenantId,
      nodeName: 'intent_recognizer',
      provider: 'openai',
      model: (llm as any).model || 'unknown',
      callType: 'chat',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationMs: duration,
      status: 'success'
    });

    const textResponse = response.content.toString();
    const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : textResponse);

    const { category, confidence } = parsed;
    const isSop = category === 'DETERMINISTIC' && confidence >= 0.8;

    await TraceRepository.create({
      tenantId: state.tenantId,
      chatId: state.chatId,
      llmCallId,
      seq: seq,
      tracePhase: 'chat',
      traceType: 'intent_classify',
      nodeName: 'intent_recognizer',
      status: 'success',
      resultSummary: `LLM classified category as: ${category} with confidence ${confidence}`
    });

    if (isSop) {
      return {
        intentDetected: 'SOP_TRIGGERED',
        traceSeq: seq + 1
      };
    } else {
      return {
        intentDetected: 'INFORMATIONAL_QUESTION',
        traceSeq: seq + 1
      };
    }
  } catch (error: any) {
    logger.error({ chatId: state.chatId, error }, 'LLM classifier error');
    return {
      intentDetected: 'INFORMATIONAL_QUESTION',
      traceSeq: seq + 1
    };
  }
}

// 2. Chat Reason Node (chat_reason_node)
export async function chatReasonNode(state: typeof ChatStateAnnotation.State): Promise<Partial<typeof ChatStateAnnotation.State>> {
  logger.info({ chatId: state.chatId }, 'Running chat_reason_node');
  const seq = state.traceSeq;
  
  // Combine custom instructions with tool descriptions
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
      nodeName: 'chat_reason_node',
      provider: 'openai',
      model: (llm as any).model || 'unknown',
      callType: 'chat',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationMs: duration,
      status: 'success'
    });

    const thought = response.additional_kwargs?.refusal || response.content.toString() || 'Executing ReAct thought...';

    await TraceRepository.create({
      tenantId: state.tenantId,
      chatId: state.chatId,
      llmCallId,
      seq: seq,
      tracePhase: 'chat',
      executionMode: 'autonomous',
      traceType: 'agent_reasoning',
      nodeName: 'chat_reason_node',
      thought: typeof thought === 'string' ? thought : JSON.stringify(thought),
      status: 'success'
    });

    return {
      messages: [response],
      iteration: state.iteration + 1,
      traceSeq: seq + 1
    };
  } catch (err: any) {
    logger.error({ chatId: state.chatId, err }, 'chat_reason_node failed');
    throw err;
  }
}

// 3. Chat Action Node (chat_action_node)
export async function chatActionNode(state: typeof ChatStateAnnotation.State): Promise<Partial<typeof ChatStateAnnotation.State>> {
  logger.info({ chatId: state.chatId }, 'Running chat_action_node');
  const seq = state.traceSeq;
  const lastMessage = state.messages[state.messages.length - 1] as any;
  const toolCalls = lastMessage.tool_calls || [];
  const results: BaseMessage[] = [];

  const pool = McpClientPool.getInstance();

  for (const toolCall of toolCalls) {
    const [system, toolName] = toolCall.name.split('__');
    if (!system || !toolName) continue;

    logger.info({ chatId: state.chatId, toolName: toolCall.name }, 'Invoking MCP tool directly in Chat-Engine ReAct loop');

    try {
      const result = await pool.executeTool(system, toolName, toolCall.args);
      const resultText = JSON.stringify(result);

      await TraceRepository.create({
        tenantId: state.tenantId,
        chatId: state.chatId,
        seq: seq,
        tracePhase: 'chat',
        executionMode: 'autonomous',
        traceType: 'tool_call',
        nodeName: 'chat_action_node',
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
      logger.error({ chatId: state.chatId, toolCall: toolCall.name, err }, 'Tool execution failed');
      
      await TraceRepository.create({
        tenantId: state.tenantId,
        chatId: state.chatId,
        seq: seq,
        tracePhase: 'chat',
        executionMode: 'autonomous',
        traceType: 'tool_call',
        nodeName: 'chat_action_node',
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

// 4. Task Generator Node (task_generator)
export async function taskGeneratorNode(state: typeof ChatStateAnnotation.State): Promise<Partial<typeof ChatStateAnnotation.State>> {
  logger.info({ chatId: state.chatId }, 'Running taskGeneratorNode');
  const seq = state.traceSeq;
  const lastMessage = state.messages[state.messages.length - 1].content.toString();

  // Create task run in db representing task trigger
  const taskRecord = await TaskRunRepository.create({
    tenantId: state.tenantId,
    userInput: lastMessage,
    createdBy: state.userId,
    sopTemplateId: state.matchedDefinitionId || undefined,
    origin: 'chat',
    status: 'pending'
  });

  await TaskEventRepository.create(state.tenantId, taskRecord.id, 'created', { origin: 'chat' }, 'system');
  await TaskEventRepository.create(state.tenantId, taskRecord.id, 'classified', { matchedSopId: state.matchedDefinitionId }, 'system');

  await TraceRepository.create({
    tenantId: state.tenantId,
    chatId: state.chatId,
    seq: seq,
    tracePhase: 'chat',
    traceType: 'definition_match',
    nodeName: 'task_generator',
    status: 'success',
    resultSummary: `Instantiated Task ID ${taskRecord.id} with origin = 'chat'`
  });

  // Asynchronously trigger Task Graph execution (Task-Engine)
  setImmediate(async () => {
    try {
      const taskEngine = require('./task-graph').getTaskEngine();

      await TaskRunRepository.update(taskRecord.id, state.tenantId, { status: 'running', startedAt: new Date() });
      await TaskEventRepository.create(state.tenantId, taskRecord.id, 'started', { goal: lastMessage }, 'system');

      const initialTaskState = {
        taskId: taskRecord.id,
        tenantId: state.tenantId,
        definitionId: state.matchedDefinitionId,
        origin: 'chat',
        planType: state.matchedDefinitionId ? 'deterministic' : 'autonomous',
        steps: [],
        currentStepIndex: 0,
        context: { goal: lastMessage },
        messages: state.messages, // Pass current conversational context for background agent
        availableTools: state.availableTools,
        iteration: 0,
        pendingApproval: false,
        requiresApproval: false,
        errors: [],
        globalErrorCount: 0,
        traceSeq: 1
      };

      taskEngine.invoke(initialTaskState, { configurable: { thread_id: taskRecord.id } })
        .then(async (finalState: any) => {
          if (finalState.requiresApproval) {
            await TaskRunRepository.update(taskRecord.id, state.tenantId, {
              status: 'suspended',
              contextSnapshot: finalState.context,
              iterationCount: finalState.iteration
            });
          } else {
            await TaskEventRepository.create(state.tenantId, taskRecord.id, 'completed', { output: finalState.messages }, 'system');
            await TaskRunRepository.update(taskRecord.id, state.tenantId, {
              status: 'completed',
              finalOutput: typeof finalState.messages === 'string' ? finalState.messages : JSON.stringify(finalState.messages),
              completedAt: new Date(),
              contextSnapshot: finalState.context,
              iterationCount: finalState.iteration,
              errorCount: finalState.globalErrorCount
            });
          }
        })
        .catch(async (err: any) => {
          logger.error({ taskId: taskRecord.id, err }, 'Task Engine execution failed');
          await TaskEventRepository.create(state.tenantId, taskRecord.id, 'failed', { error: err.message }, 'system');
          await TaskRunRepository.update(taskRecord.id, state.tenantId, {
            status: 'failed',
            finalOutput: JSON.stringify({ error: err.message }),
            completedAt: new Date()
          });
        });
    } catch (taskErr) {
      logger.error({ taskRecord: taskRecord.id, taskErr }, 'Failed to trigger Task-Engine');
    }
  });

  return {
    taskIdTriggered: taskRecord.id,
    responseContent: `Understood! I have triggered background task ${taskRecord.id} to handle this request.`,
    traceSeq: seq + 1
  };
}

// 5. Direct Response Node (direct_response)
export async function directResponseNode(state: typeof ChatStateAnnotation.State): Promise<Partial<typeof ChatStateAnnotation.State>> {
  logger.info({ chatId: state.chatId }, 'Running directResponseNode');
  const seq = state.traceSeq;

  const lastMessage = state.messages[state.messages.length - 1];
  
  await TraceRepository.create({
    tenantId: state.tenantId,
    chatId: state.chatId,
    seq: seq,
    tracePhase: 'chat',
    traceType: 'response_generate',
    nodeName: 'direct_response',
    status: 'success',
    resultSummary: `Generated final direct chat response`
  });

  return {
    responseContent: lastMessage.content.toString(),
    traceSeq: seq + 1
  };
}

// ── Router Functions ──

function chatIntentRouter(state: ChatState) {
  if (state.intentDetected === 'SOP_TRIGGERED') {
    return 'task_generator';
  } else {
    // If user question or informational
    return 'chat_reason_node';
  }
}

function chatReActRouter(state: ChatState) {
  const lastMessage = state.messages[state.messages.length - 1];
  const hasToolCalls = lastMessage && lastMessage._getType() === 'ai' &&
                       (lastMessage as any).tool_calls &&
                       Array.isArray((lastMessage as any).tool_calls) &&
                       (lastMessage as any).tool_calls.length > 0;

  if (!hasToolCalls) {
    return 'direct_response';
  }

  if (state.iteration >= 5) {
    logger.warn({ chatId: state.chatId }, 'Chat-Engine ReAct max iterations reached (5), responding directly');
    return 'direct_response';
  }

  return 'chat_action_node';
}

// ── Graph Compiler ──

import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import { DatabasePool } from '../infra/db/pg-pool';

const checkpointer = new PostgresSaver(DatabasePool.getInstance());
checkpointer.setup().catch(err => {
    logger.error({ err }, 'Failed to setup PostgresSaver checkpointer in Chat-Engine');
});

export function createChatGraph() {
  const workflow = new StateGraph(ChatStateAnnotation)
    .addNode('intent_recognizer', intentRecognizerNode)
    .addNode('chat_reason_node', chatReasonNode)
    .addNode('chat_action_node', chatActionNode)
    .addNode('task_generator', taskGeneratorNode)
    .addNode('direct_response', directResponseNode)

    .addEdge(START, 'intent_recognizer')
    .addConditionalEdges('intent_recognizer', chatIntentRouter, {
      task_generator: 'task_generator',
      chat_reason_node: 'chat_reason_node'
    })
    
    .addConditionalEdges('chat_reason_node', chatReActRouter, {
      chat_action_node: 'chat_action_node',
      direct_response: 'direct_response'
    })
    .addEdge('chat_action_node', 'chat_reason_node')
    
    .addEdge('task_generator', END)
    .addEdge('direct_response', END);

  return workflow.compile({ checkpointer });
}

let chatEngineInstance: ReturnType<typeof createChatGraph>;

export function getChatEngine() {
  if (!chatEngineInstance) {
    chatEngineInstance = createChatGraph();
  }
  return chatEngineInstance;
}
