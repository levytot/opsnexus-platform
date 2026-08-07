import { PlatformStateAnnotation } from '../state';
import { logger } from '../../infra/logger/pino.logger';
import { LlmProviderFactory } from '../../infra/llm/factory';
import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import { SopRepository } from '../../infra/db/repositories/sop.repository';

export async function classifierNode(state: typeof PlatformStateAnnotation.State): Promise<Partial<typeof PlatformStateAnnotation.State>> {
  logger.info({ taskId: state.taskId }, 'Executing ClassifierNode');
  
  const inputMessage = state.messages.length > 0 ? state.messages[state.messages.length - 1].content.toString() : '';
  
  // 1. Regex fast match from active SOP templates
  try {
    const activeSops = await SopRepository.findAllActive();
    for (const sop of activeSops) {
      if (sop.trigger_patterns && Array.isArray(sop.trigger_patterns)) {
        for (const pattern of sop.trigger_patterns) {
          try {
            const regex = new RegExp(pattern, 'i');
            if (regex.test(inputMessage)) {
              logger.info({ taskId: state.taskId, sopId: sop.id }, 'Regex match found for deterministic SOP');
              
              // Ensure DB is updated so trace logs pick it up correctly
              require('../../infra/db/repositories/task.repository').TaskRepository.update(state.taskId, {
                executionMode: 'deterministic',
                classifierConfidence: 1.0,
                intentSummary: `Matched SOP template: ${sop.name}`
              }).catch((e: any) => logger.error({ err: e }, 'Failed to update task with classifier results'));

              return {
                executionMode: 'deterministic',
                classifierConfidence: 1.0,
                matchedSopId: sop.id
              };
            }
          } catch (e) {
            logger.warn({ taskId: state.taskId, pattern }, 'Invalid regex pattern in SOP trigger_patterns');
            // simple string match fallback
            if (inputMessage.toLowerCase().includes(pattern.toLowerCase())) {
              logger.info({ taskId: state.taskId, sopId: sop.id }, 'String match found for deterministic SOP');
              
              require('../../infra/db/repositories/task.repository').TaskRepository.update(state.taskId, {
                executionMode: 'deterministic',
                classifierConfidence: 1.0,
                intentSummary: `Matched SOP template: ${sop.name}`
              }).catch((e: any) => logger.error({ err: e }, 'Failed to update task with classifier results'));

              return {
                executionMode: 'deterministic',
                classifierConfidence: 1.0,
                matchedSopId: sop.id
              };
            }
          }
        }
      }
    }
  } catch (err) {
    logger.error({ taskId: state.taskId, err }, 'Failed to fetch active SOPs for classification');
  }

  // 2. LLM lightweight classification
  logger.info({ taskId: state.taskId }, 'Falling back to LLM lightweight classification');
  const llm = LlmProviderFactory.create();
  
  // Provide available tools to the LLM to help it decide if it can solve it autonomously
  const availableToolsList = state.availableTools && state.availableTools.length > 0
    ? state.availableTools.map(t => `- ${t.system}__${t.name}: ${t.description}`).join('\n')
    : 'No specific tools available.';

  const classificationPrompt = `
You are an intent classifier for an IT operations assistant.
Classify the user's intent based on their latest message into one of these categories:

- DETERMINISTIC: ONLY select this if the user wants to execute a highly structured, strict Standard Operating Procedure (SOP) where every step is predefined and leaves no room for deviation.
- AUTONOMOUS: Select this if the user's request requires reasoning, data gathering, analysis, or if the request can be fulfilled using the available tools. For example, querying Jira, troubleshooting, or general task execution. If you see tools that can help fulfill the request, choose AUTONOMOUS.
- CLARIFY: Select this if the request is completely incomprehensible or missing critical context to even start thinking about a solution.

### Available Tools:
${availableToolsList}

### Important Routing Rule:
If the user's intent can be addressed by combining one or more of the "Available Tools" listed above, you MUST classify it as AUTONOMOUS with high confidence (e.g., 0.9 or 1.0).

Respond ONLY in JSON format with the exact following structure:
{
  "category": "DETERMINISTIC" | "AUTONOMOUS" | "CLARIFY",
  "confidence": number (0.0 to 1.0),
  "reasoning": "A brief explanation of why you chose this category and confidence."
}
  `;

  try {
    const response = await llm.invoke([
      new SystemMessage(classificationPrompt),
      new HumanMessage(inputMessage)
    ]);

    let parsedResult;
    try {
      // Assuming response.content is a stringified JSON
      const textResponse = response.content.toString();
      // Simple regex to extract json if wrapped in markdown
      const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[0] : textResponse;
      parsedResult = JSON.parse(jsonStr);
    } catch (e) {
      logger.warn({ taskId: state.taskId, content: response.content }, 'Failed to parse LLM classification response, defaulting to autonomous');
      return { executionMode: 'autonomous', classifierConfidence: 0.5 };
    }

    const { category, confidence } = parsedResult;
    logger.info({ taskId: state.taskId, category, confidence }, 'LLM Classification result');

    // Fire & forget DB update for classifier results
    require('../../infra/db/repositories/task.repository').TaskRepository.update(state.taskId, {
      executionMode: category === 'DETERMINISTIC' && confidence >= 0.8 ? 'deterministic' : (category === 'CLARIFY' || confidence < 0.4 ? 'clarify' : 'autonomous'),
      classifierConfidence: confidence,
      intentSummary: `Classified as ${category}`
    }).catch((e: any) => logger.error({ err: e }, 'Failed to update task with classifier results'));

    if (category === 'DETERMINISTIC' && confidence >= 0.8) {
      return { executionMode: 'deterministic', classifierConfidence: confidence, matchedSopId: 'inferred-sop' };
    } else if (category === 'CLARIFY' || confidence < 0.4) {
      return { executionMode: 'clarify', classifierConfidence: confidence };
    } else {
      return { executionMode: 'autonomous', classifierConfidence: confidence };
    }

  } catch (error) {
    logger.error({ taskId: state.taskId, error }, 'Error during LLM classification');
    return { executionMode: 'autonomous', classifierConfidence: 0 };
  }
}
