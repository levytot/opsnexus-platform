import { DatabasePool } from '../pg-pool';

export interface IAuditLogRecord {
  id: string;
  tenantId: string;
  taskId: string;
  iteration: number;
  mode: string;
  thought?: string;
  toolCalled?: string;
  toolArgs?: any;
  toolResult?: string;
  createdAt: Date;
}

export class AuditRepository {
  public static async create(log: Omit<IAuditLogRecord, 'id' | 'createdAt'>): Promise<IAuditLogRecord> {
    const query = `
      INSERT INTO audit_logs (tenant_id, task_id, iteration, mode, thought, tool_called, tool_args, tool_result)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING 
        id, tenant_id AS "tenantId", task_id AS "taskId", iteration, mode, 
        thought, tool_called AS "toolCalled", tool_args AS "toolArgs", tool_result AS "toolResult", 
        created_at AS "createdAt"
    `;
    const values = [
      log.tenantId, log.taskId, log.iteration, log.mode, 
      log.thought || null, log.toolCalled || null, log.toolArgs || null, log.toolResult || null
    ];
    
    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async findByTaskId(taskId: string): Promise<IAuditLogRecord[]> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", task_id AS "taskId", iteration, mode, 
        thought, tool_called AS "toolCalled", tool_args AS "toolArgs", tool_result AS "toolResult", 
        created_at AS "createdAt"
      FROM audit_logs
      WHERE task_id = $1
      ORDER BY iteration ASC, created_at ASC
    `;
    const res = await DatabasePool.query(query, [taskId]);
    return res.rows;
  }
}
