import { DatabasePool } from '../pg-pool';

export interface ITraceRecord {
  id?: string;
  tenantId: string;
  taskRunId?: string;       // Task Phase requires taskRunId, Chat Phase is NULL
  taskId?: string;          // Alias for backward compatibility / existing codebases
  chatId?: string;          // Chat Phase session association
  messageId?: string;       // Link to specific chat message
  llmCallId?: string;       // Link to LLM Call Logs (e.g. prompt/response details)
  seq: number;
  tracePhase: 'chat' | 'task';
  executionMode?: 'deterministic' | 'autonomous'; // Execution mode, optional
  traceType:
    | 'tool_call' | 'agent_reasoning'                             // General common types
    | 'intent_classify' | 'definition_match' | 'response_generate' // Chat Phase specific
    | 'approval_gate' | 'step_transition';                         // Task Phase specific
  nodeName: string;
  iteration?: number;
  thought?: string;
  systemName?: string;
  toolName?: string;
  toolArgs?: any;
  status: 'running' | 'success' | 'failed' | 'skipped';
  resultSummary?: string;
  errorMessage?: string;
  startedAt?: Date;
  completedAt?: Date;
}

export class TraceRepository {
  public static async create(trace: ITraceRecord): Promise<string> {
    const query = `
      INSERT INTO opsn_execution_traces (
        tenant_id, task_run_id, chat_id, message_id, llm_call_id, seq, trace_phase, execution_mode, trace_type, node_name,
        iteration, thought, system_name, tool_name, tool_args,
        status, result_summary, error_message, started_at, completed_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15,
        $16, $17, $18, COALESCE($19, now()), $20
      )
      RETURNING id
    `;
    const values = [
      trace.tenantId,
      trace.taskRunId || trace.taskId || null,
      trace.chatId || null,
      trace.messageId || null,
      trace.llmCallId || null,
      trace.seq,
      trace.tracePhase,
      trace.executionMode || null,
      trace.traceType,
      trace.nodeName,
      trace.iteration || null,
      trace.thought || null,
      trace.systemName || null,
      trace.toolName || null,
      trace.toolArgs ? JSON.stringify(trace.toolArgs) : null,
      trace.status,
      trace.resultSummary || null,
      trace.errorMessage || null,
      trace.startedAt || null,
      trace.completedAt || null
    ];
    
    const res = await DatabasePool.query(query, values);
    return res.rows[0].id;
  }

  public static async findByTaskRunId(taskRunId: string): Promise<any[]> {
    const query = `
      SELECT
        id,
        tenant_id AS "tenantId",
        task_run_id AS "taskRunId",
        chat_id AS "chatId",
        message_id AS "messageId",
        llm_call_id AS "llmCallId",
        seq,
        trace_phase AS "tracePhase",
        execution_mode AS "executionMode",
        trace_type AS "traceType",
        node_name AS "nodeName",
        iteration,
        thought,
        system_name AS "systemName",
        tool_name AS "toolName",
        tool_args AS "toolArgs",
        status,
        result_summary AS "resultSummary",
        error_message AS "errorMessage",
        started_at AS "startedAt",
        completed_at AS "completedAt"
      FROM opsn_execution_traces
      WHERE task_run_id = $1
      ORDER BY seq ASC
    `;
    const res = await DatabasePool.query(query, [taskRunId]);
    return res.rows.map(row => ({
      iteration: row.iteration || 0,
      mode: row.executionMode || 'deterministic',
      thought: row.thought || row.resultSummary,
      toolCalled: row.toolName,
      toolArgs: row.toolArgs ? (typeof row.toolArgs === 'string' ? JSON.parse(row.toolArgs) : row.toolArgs) : undefined,
      toolResult: row.resultSummary || row.errorMessage,
      timestamp: row.completedAt ? new Date(row.completedAt).getTime() : new Date(row.startedAt).getTime()
    }));
  }
}
