import { DatabasePool } from '../pg-pool';

export interface ITaskRecord {
  id: string;
  tenantId: string;
  createdBy?: string;
  name: string;
  description?: string;
  objective: string;
  executionMode: 'pending' | 'deterministic' | 'autonomous';
  sopTemplateId?: string;
  agentId?: string;
  defaultInputs: any;
  timeoutSeconds: number;
  maxRetries: number;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'active' | 'disabled' | 'archived';
  runCount: number;
  lastRunAt?: Date;
  lastRunId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export class TaskRepository {
  public static async create(data: Partial<ITaskRecord> & { tenantId: string; name: string; objective: string }): Promise<ITaskRecord> {
    const query = `
      INSERT INTO opsn_tasks (
        tenant_id, created_by, name, description, objective,
        execution_mode, sop_template_id, agent_id,
        default_inputs, timeout_seconds, max_retries, risk_level, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING 
        id, tenant_id AS "tenantId", created_by AS "createdBy", name, description, objective,
        execution_mode AS "executionMode", sop_template_id AS "sopTemplateId", agent_id AS "agentId",
        default_inputs AS "defaultInputs", timeout_seconds AS "timeoutSeconds", max_retries AS "maxRetries",
        risk_level AS "riskLevel", status, run_count AS "runCount", last_run_at AS "lastRunAt", last_run_id AS "lastRunId",
        created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const values = [
      data.tenantId,
      data.createdBy || null,
      data.name,
      data.description || null,
      data.objective,
      data.executionMode || 'pending',
      data.sopTemplateId || null,
      data.agentId || null,
      data.defaultInputs ? JSON.stringify(data.defaultInputs) : '{}',
      data.timeoutSeconds || 300,
      data.maxRetries || 0,
      data.riskLevel || 'LOW',
      data.status || 'active'
    ];

    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async update(id: string, tenantId: string, data: Partial<ITaskRecord>): Promise<ITaskRecord | null> {
    const updates: string[] = [];
    const values: any[] = [id, tenantId];
    let paramIndex = 3;

    const fields: Record<string, string> = {
      name: 'name',
      description: 'description',
      objective: 'objective',
      executionMode: 'execution_mode',
      sopTemplateId: 'sop_template_id',
      agentId: 'agent_id',
      defaultInputs: 'default_inputs',
      timeoutSeconds: 'timeout_seconds',
      maxRetries: 'max_retries',
      riskLevel: 'risk_level',
      status: 'status',
      runCount: 'run_count',
      lastRunAt: 'last_run_at',
      lastRunId: 'last_run_id'
    };

    for (const [key, columnName] of Object.entries(fields)) {
      if (data[key as keyof ITaskRecord] !== undefined) {
        updates.push(`${columnName} = $${paramIndex++}`);
        const val = data[key as keyof ITaskRecord];
        if (key === 'defaultInputs') {
          values.push(JSON.stringify(val));
        } else if (key === 'lastRunAt') {
          values.push(val ? new Date(val as Date).toISOString() : null);
        } else {
          values.push(val);
        }
      }
    }

    if (updates.length === 0) return null;

    const query = `
      UPDATE opsn_tasks
      SET ${updates.join(', ')}, updated_at = NOW()
      WHERE id = $1 AND tenant_id = $2
      RETURNING 
        id, tenant_id AS "tenantId", created_by AS "createdBy", name, description, objective,
        execution_mode AS "executionMode", sop_template_id AS "sopTemplateId", agent_id AS "agentId",
        default_inputs AS "defaultInputs", timeout_seconds AS "timeoutSeconds", max_retries AS "maxRetries",
        risk_level AS "riskLevel", status, run_count AS "runCount", last_run_at AS "lastRunAt", last_run_id AS "lastRunId",
        created_at AS "createdAt", updated_at AS "updatedAt"
    `;

    const res = await DatabasePool.query(query, values);
    return res.rows[0] || null;
  }

  public static async findById(id: string, tenantId: string): Promise<ITaskRecord | null> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", created_by AS "createdBy", name, description, objective,
        execution_mode AS "executionMode", sop_template_id AS "sopTemplateId", agent_id AS "agentId",
        default_inputs AS "defaultInputs", timeout_seconds AS "timeoutSeconds", max_retries AS "maxRetries",
        risk_level AS "riskLevel", status, run_count AS "runCount", last_run_at AS "lastRunAt", last_run_id AS "lastRunId",
        created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_tasks
      WHERE id = $1 AND tenant_id = $2
    `;
    const res = await DatabasePool.query(query, [id, tenantId]);
    return res.rows[0] || null;
  }

  public static async list(tenantId: string): Promise<ITaskRecord[]> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", created_by AS "createdBy", name, description, objective,
        execution_mode AS "executionMode", sop_template_id AS "sopTemplateId", agent_id AS "agentId",
        default_inputs AS "defaultInputs", timeout_seconds AS "timeoutSeconds", max_retries AS "maxRetries",
        risk_level AS "riskLevel", status, run_count AS "runCount", last_run_at AS "lastRunAt", last_run_id AS "lastRunId",
        created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_tasks
      WHERE tenant_id = $1 AND status = 'active'
      ORDER BY created_at DESC
    `;
    const res = await DatabasePool.query(query, [tenantId]);
    return res.rows;
  }
}
