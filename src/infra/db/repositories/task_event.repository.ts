import { DatabasePool } from '../pg-pool';

export interface ITaskEventRecord {
  id: string;
  tenantId: string;
  taskId: string;
  eventType: string;
  payload: any;
  emittedBy?: string;
  createdAt: Date;
}

export class TaskEventRepository {
  public static async create(tenantId: string, taskId: string, eventType: string, payload: any, emittedBy?: string): Promise<ITaskEventRecord> {
    const query = `
      INSERT INTO opsn_task_events (tenant_id, task_run_id, event_type, payload, emitted_by)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING
        id, tenant_id AS "tenantId", task_run_id AS "taskId", event_type AS "eventType",
        payload, emitted_by AS "emittedBy", created_at AS "createdAt"
    `;
    const values = [tenantId, taskId, eventType, typeof payload === 'string' ? payload : JSON.stringify(payload || {}), emittedBy || null];
    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async findByTaskId(taskId: string): Promise<ITaskEventRecord[]> {
    const query = `
      SELECT
        id, tenant_id AS "tenantId", task_run_id AS "taskId", event_type AS "eventType",
        payload, emitted_by AS "emittedBy", created_at AS "createdAt"
      FROM opsn_task_events
      WHERE task_run_id = $1
      ORDER BY created_at ASC
    `;
    const res = await DatabasePool.query(query, [taskId]);
    return res.rows;
  }
}
