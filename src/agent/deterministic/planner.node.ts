import { PlatformStateAnnotation, ISopStep } from '../state';
import { logger } from '../../infra/logger/pino.logger';
import { SopRepository } from '../../infra/db/repositories/sop.repository';

export async function plannerNode(state: typeof PlatformStateAnnotation.State): Promise<Partial<typeof PlatformStateAnnotation.State>> {
  logger.info({ taskId: state.taskId, matchedSopId: state.matchedSopId }, 'Executing Deterministic PlannerNode');
  
  if (!state.matchedSopId) {
    logger.warn({ taskId: state.taskId }, 'No matched SOP ID found in state, falling back to autonomous mode');
    return {
      executionMode: 'autonomous'
    };
  }

  try {
    const template = await SopRepository.findById(state.matchedSopId);
    
    if (!template) {
      logger.error({ taskId: state.taskId, sopId: state.matchedSopId }, 'SOP Template not found in database');
      return {
        executionMode: 'autonomous',
        globalErrorCount: state.globalErrorCount + 1
      };
    }

    // 1. In a real system, you would resolve variables from the user's input against the inputs_schema.
    // For now, we'll assume the inputs are pre-extracted or we just pass the raw input.
    const resolvedInputs = {
       goal: state.messages.length > 0 ? state.messages[state.messages.length - 1].content.toString() : '',
       jql_script: state.messages.length > 0 ? state.messages[state.messages.length - 1].content.toString().replace(/.*(project\s*=|status\s*=).*|.*$/ig, '$1') : '' // basic fallback mock
    };

    // 2. Instantiate steps
    const instantiatedSteps: ISopStep[] = template.steps.map((stepDef: any, index: number) => ({
      id: stepDef.id || `step-${index}`,
      system: stepDef.system,
      action: stepDef.action,
      type: stepDef.type,
      prompt: stepDef.prompt,
      params: stepDef.params || {},
      status: 'PENDING',
      retryCount: 0
    }));

    logger.info({ taskId: state.taskId, sopId: template.id, stepCount: instantiatedSteps.length }, 'SOP Template successfully instantiated');

    // Add to execution Trace for visualization
    const newTraceEntry = {
      iteration: state.iteration,
      mode: 'deterministic' as const,
      thought: `Instantiated SOP Template: ${template.name} with ${instantiatedSteps.length} steps`,
      toolCalled: 'planner',
      toolArgs: { matchedSopId: state.matchedSopId, inputs: resolvedInputs },
      toolResult: 'SUCCESS',
      timestamp: Date.now()
    };

    return {
      steps: instantiatedSteps,
      currentStepIndex: 0,
      executionTrace: state.executionTrace ? [...state.executionTrace, newTraceEntry] : [newTraceEntry],
      contextMap: {
        ...state.contextMap,
        inputs: resolvedInputs
      }
    };
  } catch (error) {
    logger.error({ taskId: state.taskId, error }, 'Failed to load and instantiate SOP');
    return {
      executionMode: 'autonomous',
      globalErrorCount: state.globalErrorCount + 1
    };
  }
}
