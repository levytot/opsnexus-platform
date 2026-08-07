import { PlatformStateAnnotation } from '../state';
import { logger } from '../../infra/logger/pino.logger';
import { McpClientPool } from '../../mcp/client-pool';
import { GuardEngine } from '../guard';
import { TaskEventRepository } from '../../infra/db/repositories/task_event.repository';
import { ApprovalRepository } from '../../infra/db/repositories/approval.repository';
import { McpToolRepository } from '../../infra/db/repositories/mcp_tool.repository';
import { LlmProviderFactory } from '../../infra/llm/factory';
import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import { resolver } from '../../core/resolver/variable.resolver';

export async function executorNode(state: typeof PlatformStateAnnotation.State): Promise<Partial<typeof PlatformStateAnnotation.State>> {
  logger.info({ taskId: state.taskId, stepIndex: state.currentStepIndex, contextMap: state.contextMap }, 'Executing Deterministic ExecutorNode');
  
  if (state.currentStepIndex >= state.steps.length) {
    return {};
  }

  const step = state.steps[state.currentStepIndex];
  
  // 1. Resolve variables using current contextMap
  // Initialize to empty object if undefined (e.g. llm_action might not have params, but prompt instead)
  const rawParams = step.params || {};
  let resolvedParams = resolver.resolveObject(rawParams as Record<string, unknown>, state.contextMap as unknown as Record<string, unknown>);
  logger.info({ rawParams, resolvedParams, contextMapSteps: state.contextMap?.steps }, 'Variable resolution check');

  // If this is an LLM action, resolve the prompt too
  let resolvedPrompt = (step as any).prompt;
  if ((step as any).type === 'llm_action' && (step as any).prompt) {
    resolvedPrompt = resolver.resolveString((step as any).prompt, state.contextMap as unknown as Record<string, unknown>);
  }

  // 2. Evaluate Risk and required approvals
  const riskSystem = step.system || 'llm';
  const riskAction = step.action || 'llm_action';
  const riskParams = (step as any).type === 'llm_action' ? { prompt: resolvedPrompt } : resolvedParams;
  
  // Lookup tool definition from DB to check if it inherently requires approval
  let toolRequiresApproval = false;
  if ((step as any).type !== 'llm_action' && step.system && step.action) {
    try {
      const activeTools = await McpToolRepository.findActiveTools();
      const toolDef = activeTools.find(t => t.system === step.system && t.name === step.action);
      if (toolDef && toolDef.requiresApproval) {
        toolRequiresApproval = true;
      }
    } catch (err) {
      logger.error({ err, system: step.system, action: step.action }, 'Failed to lookup tool definition');
    }
  }

  // Also pass explicit required_approval from step if available
  const explicitRequiresApproval = (step as any).required_approval === true || toolRequiresApproval;
  const overrides = explicitRequiresApproval ? { forceApproval: true } : undefined;
  
  const riskLevel = GuardEngine.evaluateRisk(riskSystem, riskAction, riskParams, overrides);

  // When we resume from approval, the system API logic sets `requiresApproval: false`.
  // But if we simply re-evaluate risk, it will trigger HIGH risk again and suspend again, creating an infinite loop.
  // We need to check if an approval record for THIS step was recently 'approved'.
  let isAlreadyApproved = false;
  
  if (state.requiresApproval === false && (explicitRequiresApproval || riskLevel !== 'LOW')) {
    const { DatabasePool } = require('../../infra/db/pg-pool');
    const latestApprovalResult = await DatabasePool.query(
      `SELECT status FROM opsn_approvals WHERE task_id = $1 AND trigger_step_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [state.taskId, step.id]
    );
    if (latestApprovalResult.rows[0]?.status === 'approved') {
      isAlreadyApproved = true;
    }
  }

  if (!isAlreadyApproved && (explicitRequiresApproval || riskLevel !== 'LOW')) {
    logger.warn({ taskId: state.taskId, stepId: step.id, riskLevel }, 'SOP Step requires human approval');
    
    await ApprovalRepository.create({
      tenantId: state.tenantId,
      taskId: state.taskId,
      triggerNode: 'detExecutor',
      triggerStepId: step.id,
      triggerTool: `${riskSystem}__${riskAction}`,
      riskLevel: explicitRequiresApproval ? 'HIGH' : riskLevel,
      guardReason: `Risk level ${riskLevel} detected for SOP step ${step.id}`,
      requestedArgs: riskParams,
      snapshotState: state
    });

    await TaskEventRepository.create(state.tenantId, state.taskId, 'hitl_requested', {
      stepId: step.id,
      riskLevel
    });

    return {
      requiresApproval: true
    };
  }

  // Emit step started event (Only if we haven't already hit approval for this step)
  await TaskEventRepository.create(state.tenantId, state.taskId, 'step_started', {
    stepId: step.id,
    system: step.system || 'llm',
    action: step.action || 'llm_action',
    resolvedParams: (step as any).type === 'llm_action' ? { prompt: resolvedPrompt } : resolvedParams
  });

  try {
    let resultOutput: any = null;

    if ((step as any).type === 'llm_action') {
      logger.info({ taskId: state.taskId }, 'Executing LLM Action for SOP Step');
      const llm = LlmProviderFactory.create();

      // if ((step as any).output_schema) {
      //   llm = llm.withStructuredOutput((step as any).output_schema);
      // }
      
      const response = await llm.invoke([
        new HumanMessage(resolvedPrompt || '')
      ]);
      
      let parsedResponse;
      try {
        // Attempt to parse as JSON if output_schema is provided or it looks like JSON
        const text = response.content.toString();
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsedResponse = JSON.parse(jsonMatch[0]);
        } else {
          parsedResponse = text;
        }
      } catch (e) {
        parsedResponse = response.content.toString();
      }
      resultOutput = parsedResponse;

    } else {
      // Standard MCP Action
      const mcpPool = McpClientPool.getInstance();
      logger.info({ taskId: state.taskId, system: step.system, action: step.action }, 'Executing MCP Action for SOP Step');
      const result = await mcpPool.executeTool(step.system, step.action, resolvedParams);
      
      try {
        // Try to parse the text result into an object for easier context passing
        if (typeof result.content === 'string') {
           const jsonMatch = (result.content as string).match(/\{[\s\S]*\}|\[[\s\S]*\]/);
           if (jsonMatch) {
             resultOutput = JSON.parse(jsonMatch[0]);
           } else {
             resultOutput = result.content;
           }
        } else if (Array.isArray(result.content) && result.content[0] && result.content[0].type === 'text') {
           const text = result.content[0].text || '';
           const jsonMatch = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
           if (jsonMatch) {
             resultOutput = JSON.parse(jsonMatch[0]);
           } else {
             resultOutput = text;
           }
        } else {
          resultOutput = result.content;
        }
      } catch (e) {
        resultOutput = result.content;
      }
    }
    
    await TaskEventRepository.create(state.tenantId, state.taskId, 'step_completed', {
      stepId: step.id,
      result: resultOutput
    });

    // Update step status
    const updatedSteps = [...state.steps];
    updatedSteps[state.currentStepIndex] = {
      ...step,
      status: 'SUCCESS',
      completedAt: Date.now()
    };

    // Add to execution Trace for visualization
    const newTraceEntry = {
      iteration: state.iteration,
      mode: 'deterministic' as const,
      thought: `Executing SOP step ${state.currentStepIndex + 1}/${state.steps.length}: ${step.id}`,
      toolCalled: `${riskSystem}__${riskAction}`,
      toolArgs: riskParams,
      toolResult: typeof resultOutput === 'string' ? resultOutput : JSON.stringify(resultOutput),
      timestamp: Date.now()
    };

    // Need to initialize contextMap properly if it doesn't exist
    const currentContextMap = state.contextMap || { steps: {} };
    const currentStepsContext = currentContextMap.steps || {};

    return {
      currentStepIndex: state.currentStepIndex + 1,
      steps: updatedSteps,
      executionTrace: [newTraceEntry],
      contextMap: {
        inputs: currentContextMap.inputs || {},
        steps: {
          ...currentStepsContext,
          [step.id]: { output: resultOutput }
        }
      }
    };
  } catch (error: any) {
    logger.error({ taskId: state.taskId, stepId: step.id, error }, 'Error executing Action');
    
    await TaskEventRepository.create(state.tenantId, state.taskId, 'step_failed', {
      stepId: step.id,
      error: error.message
    });

    const updatedSteps = [...state.steps];
    updatedSteps[state.currentStepIndex] = {
      ...step,
      status: 'FAILED',
      error: error.message,
      completedAt: Date.now()
    };

    // Add error to trace
    const errorTraceEntry = {
      iteration: state.iteration,
      mode: 'deterministic' as const,
      thought: `SOP step ${step.id} failed`,
      toolCalled: `${riskSystem}__${riskAction}`,
      toolArgs: riskParams,
      toolResult: `ERROR: ${error.message}`,
      timestamp: Date.now()
    };

    // We pause execution on failure. Real implementations might have retries.
    return {
      steps: updatedSteps,
      executionTrace: [errorTraceEntry],
      globalErrorCount: state.globalErrorCount + 1,
      executionMode: 'autonomous' // Fallback to autonomous mode to self-heal
    };
  }
}
