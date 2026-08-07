import { PlatformStateAnnotation } from '../state';
import { TaskEventRepository } from '../../infra/db/repositories/task_event.repository';
import { logger } from '../../infra/logger/pino.logger';
import { LlmProviderFactory } from '../../infra/llm/factory';
import { AIMessage } from '@langchain/core/messages';

export async function reasonNode(state: typeof PlatformStateAnnotation.State): Promise<Partial<typeof PlatformStateAnnotation.State>> {
  logger.info({ taskId: state.taskId, iteration: state.iteration }, 'Executing React ReasonNode');
  await TaskEventRepository.create(state.tenantId, state.taskId, 'step_started', { node: 'reactReason', iteration: state.iteration }, 'reactReason');
  
  const llm = LlmProviderFactory.create();
  
  logger.info({
    taskId: state.taskId,
    toolsCount: state.availableTools?.length,
    tools: state.availableTools?.map(t => `${t.system}__${t.name}`)
  }, 'Tools available in reasonNode state');

  // Convert ToolDescriptors into LangChain compatible tools
  const tools = state.availableTools.map(t => ({
    type: 'function',
    function: {
      name: `${t.system}__${t.name}`,
      description: t.description || 'No description provided', // OpenAI requires a description
      parameters: Object.keys(t.inputSchema || {}).length > 0 ? t.inputSchema : { type: 'object', properties: {} } // OpenAI requires valid JSON schema
    }
  }));

  const modelWithTools = tools.length > 0 ? llm.bindTools(tools as any) : llm;

  logger.info({
    taskId: state.taskId,
    hasTools: tools.length > 0
  }, 'Invoking model with tools');

  const response = await modelWithTools.invoke(state.messages) as AIMessage;
  
  logger.info({
    taskId: state.taskId,
    responseType: response._getType(),
    toolCalls: response.tool_calls,
    invalidToolCalls: response.invalid_tool_calls
  }, 'Model response received in reasonNode');

  // Extract reasoning thought if present (some models provide internal reasoning in specific properties or content)
  let thought = 'Reasoning about next tool calls or final answer';
  if (typeof response.content === 'string' && response.content.trim().length > 0) {
     thought = response.content.trim();
  }

  const traceEntry = {
    timestamp: Date.now(),
    mode: 'autonomous' as const,
    thought: thought,
    iteration: state.iteration
  };

  await TaskEventRepository.create(state.tenantId, state.taskId, 'step_completed', { node: 'reactReason', thought, iteration: state.iteration }, 'reactReason');

  // Fire & forget DB insert
  require('../../infra/db/repositories/trace.repository').TraceRepository.create({
    tenantId: state.tenantId,
    taskId: state.taskId,
    seq: (state.executionTrace?.length || 0) + 1,
    mode: 'autonomous',
    nodeName: 'reasonNode',
    iteration: state.iteration,
    thought: thought,
    status: 'success',
    completedAt: new Date()
  }).catch((e: any) => logger.error({ err: e }, 'Failed to insert execution trace to DB'));

  return {
    iteration: state.iteration + 1,
    messages: [response],
    executionTrace: [traceEntry]
  };
}
