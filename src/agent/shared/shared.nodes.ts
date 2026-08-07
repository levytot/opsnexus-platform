import { PlatformStateAnnotation } from '../state';
import { logger } from '../../infra/logger/pino.logger';

import { LlmProviderFactory } from '../../infra/llm/factory';
import { HumanMessage, AIMessage } from '@langchain/core/messages';

export async function summarizerNode(state: typeof PlatformStateAnnotation.State): Promise<Partial<typeof PlatformStateAnnotation.State>> {
  logger.info({ taskId: state.taskId }, 'Executing SummarizerNode');
  
  const llm = LlmProviderFactory.create();
  
  let result = "Task completed successfully.";
  
  if (state.messages.length > 0) {
    const lastMsg = state.messages[state.messages.length - 1];
    if (lastMsg._getType() === 'ai' && typeof lastMsg.content === 'string') {
      result = lastMsg.content;
    } else {
      try {
        const response = await llm.invoke([
          ...state.messages,
          new HumanMessage('Please summarize the final result of the actions you just performed in a short, user-friendly response.')
        ]);
        result = String(response.content);
      } catch (e) {
        logger.error(e, 'Failed to generate summary');
      }
    }
  }
  
  // Create a final message to represent the summary
  const summaryMessage = new AIMessage(result);
  
  return {
    messages: [summaryMessage],
    executionTrace: [{
      timestamp: Date.now(),
      mode: 'autonomous',
      thought: `Final Summary: ${result}`,
      iteration: state.iteration
    }]
  };
}

export async function clarificationNode(state: typeof PlatformStateAnnotation.State): Promise<Partial<typeof PlatformStateAnnotation.State>> {
  logger.info({ taskId: state.taskId }, 'Executing ClarificationNode');
  
  // TODO: Generate clarifying questions for user
  
  return {};
}
