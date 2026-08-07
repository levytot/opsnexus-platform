/**
 * @file action.node.ts
 * @description Executes tools selected by the ReAct Reason node via the MCP Client Pool.
 * @dependencies src/agent/state, src/infra/logger/pino.logger, src/mcp/client-pool, DomainException
 */
import { PlatformStateAnnotation } from '../state';
import { TaskEventRepository } from '../../infra/db/repositories/task_event.repository';
import { logger } from '../../infra/logger/pino.logger';
import { McpClientPool } from '../../mcp/client-pool';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';
import { ToolMessage, AIMessage } from '@langchain/core/messages';
import { GuardEngine } from '../guard';
import { NodeInterrupt } from '@langchain/langgraph';

export async function actionNode(state: typeof PlatformStateAnnotation.State): Promise<Partial<typeof PlatformStateAnnotation.State>> {
  logger.info({ taskId: state.taskId, iteration: state.iteration }, 'Executing React ActionNode');
  await TaskEventRepository.create(state.tenantId, state.taskId, 'step_started', { node: 'reactAction', iteration: state.iteration }, 'reactAction');
  
  const lastMessage = state.messages[state.messages.length - 1];
  
  // Guard check: ensures the last message is an AI message with tool calls
  if (!lastMessage || lastMessage._getType() !== 'ai' || !('tool_calls' in lastMessage)) {
    const errorMsg = 'Expected AI message with tool_calls in ActionNode';
    await TaskEventRepository.create(state.tenantId, state.taskId, 'step_failed', { node: 'reactAction', error: errorMsg }, 'reactAction');
    throw new DomainException(ErrorCode.AGENT_ORCHESTRATION_ERROR, errorMsg);
  }

  const toolCalls = (lastMessage as any).tool_calls || [];
  const results: ToolMessage[] = [];
  const mcpPool = McpClientPool.getInstance();

  for (const toolCall of toolCalls) {
    let resultString = '';
    let system = '';
    let toolName = '';
    let executionError: any = null;

    // Constraint 12: Tool name format {system}__{toolName}
    const parts = toolCall.name.split('__');
    system = parts[0];
    toolName = parts[1];

    if (!system || !toolName) {
      executionError = new DomainException(ErrorCode.VALIDATION_ERROR, `Invalid tool name format: ${toolCall.name}. Expected {system}__{toolName}`);
      resultString = executionError.message;
      results.push(new ToolMessage({
        tool_call_id: toolCall.id,
        content: `Error: ${resultString}`,
        name: toolCall.name
      }));
      continue;
    }

    try {
      // Look up tool metadata from state to check requires_approval
      // Note: LangChain binds tools using the formatted name {system}__{toolName}
      const toolDescriptor = state.availableTools?.find(t => `${t.system}__${t.name}` === toolCall.name);
      // Fallback to GuardEngine heuristic if tool descriptor isn't available or explicit
      const requiresApproval = toolDescriptor?.requiresApproval ?? GuardEngine.requiresApproval(system, toolName, toolCall.args || {});
      
      // If requiresApproval is true, we must suspend execution by throwing NodeInterrupt.
      // IMPORTANT: When LangGraph resumes after an interrupt, it re-executes the node from the start.
      // Therefore, we must NOT throw the interrupt if the tool has already been approved.
      // We check state.requiresApproval which is set to false when the task is resumed via the resume endpoint.
      if (requiresApproval && state.requiresApproval !== false) {
        logger.info({ taskId: state.taskId, system, toolName }, 'ActionNode paused for human approval');
        
        // Throwing NodeInterrupt suspends the execution and saves the state
        // The LangGraph checkpointer will allow resumption from this exact spot once approved
        throw new NodeInterrupt(`Approval required for tool execution: ${toolCall.name}`);
      }

      logger.info({ taskId: state.taskId, system, toolName }, 'ActionNode invoking MCP Tool');

      // Ensure the system name matches what client-pool registered (it prefixes with opsnexus- locally in client initialization, but uses original name for registration)
      // Actually, looking at client-pool.ts, it registers with the exact config.name.
      // Call MCP Gateway
      const mcpResult = await mcpPool.executeTool(system, toolName, toolCall.args);
      
      // Serialize output for LLM
      resultString = JSON.stringify(mcpResult.content);

      results.push(new ToolMessage({
        tool_call_id: toolCall.id,
        content: resultString,
        name: toolCall.name
      }));
      
      await TaskEventRepository.create(state.tenantId, state.taskId, 'step_completed', { node: 'reactAction', tool: toolCall.name, result: resultString }, 'reactAction');

    } catch (error: any) {
      // Re-throw NodeInterrupt so LangGraph catches it to pause execution
      if (error.name === 'NodeInterrupt') {
        throw error;
      }
      
      executionError = error;
      logger.error({ err: error, tool: toolCall.name }, 'Tool execution failed in ActionNode');
      resultString = error instanceof Error ? error.message : String(error);
      
      await TaskEventRepository.create(state.tenantId, state.taskId, 'step_failed', { node: 'reactAction', tool: toolCall.name, error: resultString }, 'reactAction');
      
      // Feedback loop: provide error back to LLM to let it reason about the failure
      results.push(new ToolMessage({
        tool_call_id: toolCall.id,
        content: `Error executing tool: ${resultString}`,
        name: toolCall.name
      }));
    }
    
    const newTrace = structuredClone(state.executionTrace || []);
    const traceEntry = {
      iteration: state.iteration,
      mode: 'autonomous' as const,
      toolCalled: toolCall.name,
      toolArgs: toolCall.args,
      toolResult: resultString,
      timestamp: Date.now()
    };
    newTrace.push(traceEntry);
    
    // Fire & forget DB insert
    require('../../infra/db/repositories/trace.repository').TraceRepository.create({
      tenantId: state.tenantId,
      taskId: state.taskId,
      seq: newTrace.length,
      mode: 'autonomous',
      nodeName: 'actionNode',
      iteration: state.iteration,
      systemName: system,
      toolName: toolName,
      toolArgs: toolCall.args,
      status: executionError ? 'failed' : 'success',
      resultSummary: resultString ? resultString.substring(0, 4000) : undefined,
      errorMessage: executionError instanceof Error ? executionError.message : (executionError ? String(executionError) : undefined),
      completedAt: new Date()
    }).catch((e: any) => logger.error({ err: e }, 'Failed to insert execution trace to DB'));

    // Assign back to update trace cumulatively
    state.executionTrace = newTrace;
  }


  return {
    messages: results,
    executionTrace: state.executionTrace
  };
}
