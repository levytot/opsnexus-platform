import { DatabasePool } from '../pg-pool';

export interface ITraceRecord {
  id?: string;
  tenantId: string;
  taskId: string;
  seq: number;
  mode: 'deterministic' | 'autonomous';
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
        tenant_id, task_id, seq, mode, node_name, 
        iteration, thought, system_name, tool_name, tool_args,
        status, result_summary, error_message, started_at, completed_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, COALESCE($14, now()), $15)
      RETURNING id
    `;
    const values = [
      trace.tenantId, trace.taskId, trace.seq, trace.mode, trace.nodeName,
      trace.iteration, trace.thought, trace.systemName, trace.toolName, 
      trace.toolArgs ? JSON.stringify(trace.toolArgs) : null,
      trace.status, trace.resultSummary, trace.errorMessage,
      trace.startedAt, trace.completedAt
    ];
    
    const res = await DatabasePool.query(query, values);
    return res.rows[0].id;
  }
}
