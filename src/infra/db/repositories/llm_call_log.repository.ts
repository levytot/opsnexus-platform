import { DatabasePool } from '../pg-pool';

export interface ILlmCallLogRecord {
  id?: string;
  tenantId: string;
  taskRunId?: string;
  taskId?: string; // Alias for backward compatibility
  nodeName: string;
  provider: string;
  model: string;
  callType: 'chat' | 'tool_call' | 'embedding';
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationMs: number;
  status: 'success' | 'error' | 'timeout';
  errorMessage?: string;
  createdAt?: Date;
}

export class LlmCallLogRepository {
  public static async create(log: ILlmCallLogRecord): Promise<string> {
    const query = `
      INSERT INTO opsn_llm_call_logs (
        tenant_id, task_run_id, node_name, provider, model, call_type,
        prompt_tokens, completion_tokens, total_tokens, duration_ms, status, error_message
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
      )
      RETURNING id
    `;
    const values = [
      log.tenantId,
      log.taskRunId || log.taskId || null,
      log.nodeName,
      log.provider,
      log.model,
      log.callType,
      log.promptTokens,
      log.completionTokens,
      log.totalTokens,
      log.durationMs,
      log.status,
      log.errorMessage || null
    ];

    const res = await DatabasePool.query(query, values);
    return res.rows[0].id;
  }
}
