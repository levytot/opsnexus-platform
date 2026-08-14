import { DatabasePool } from '../pg-pool';

export interface ITaskRunRecord {
  id: string;
  tenantId: string;
  createdBy?: string;
  parentRunId?: string;
  userInput: string;
  intentSummary?: string;
  executionMode: 'pending' | 'deterministic' | 'autonomous' | 'clarify';
  classifierConfidence?: number;
  sopTemplateId?: string;
  status: 'pending' | 'running' | 'suspended' | 'completed' | 'failed' | 'cancelled' | 'timeout';
  totalSteps: number;
  completedSteps: number;
  failedSteps: number;
  iterationCount: number;
  errorCount: number;
  contextSnapshot?: any;
  finalOutput?: string;
  startedAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  taskId?: string;
  origin: 'chat' | 'manual' | 'schedule' | 'api';
  agentId?: string;
  triggeredByMessageId?: string;
}

export class TaskRunRepository {
  public static async create(data: Partial<ITaskRunRecord> & { tenantId: string; userInput: string }): Promise<ITaskRunRecord> {
    const query = `
      INSERT INTO opsn_task_runs (
        tenant_id, created_by, parent_run_id, user_input, intent_summary,
        execution_mode, classifier_confidence, sop_template_id, status,
        total_steps, completed_steps, failed_steps, iteration_count, error_count,
        context_snapshot, final_output, started_at, completed_at,
        task_id, origin, agent_id, triggered_by_message_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
      RETURNING 
        id, tenant_id AS "tenantId", created_by AS "createdBy", parent_run_id AS "parentRunId",
        user_input AS "userInput", intent_summary AS "intentSummary", execution_mode AS "executionMode",
        classifier_confidence AS "classifierConfidence", sop_template_id AS "sopTemplateId", status,
        total_steps AS "totalSteps", completed_steps AS "completedSteps", failed_steps AS "failedSteps",
        iteration_count AS "iterationCount", error_count AS "errorCount", context_snapshot AS "contextSnapshot",
        final_output AS "finalOutput", started_at AS "startedAt", completed_at AS "completedAt",
        created_at AS "createdAt", updated_at AS "updatedAt",
        task_id AS "taskId", origin, agent_id AS "agentId", triggered_by_message_id AS "triggeredByMessageId"
    `;
    const values = [
      data.tenantId,
      data.createdBy || null,
      data.parentRunId || null,
      data.userInput,
      data.intentSummary || null,
      data.executionMode || 'pending',
      data.classifierConfidence || null,
      data.sopTemplateId || null,
      data.status || 'pending',
      data.totalSteps || 0,
      data.completedSteps || 0,
      data.failedSteps || 0,
      data.iterationCount || 0,
      data.errorCount || 0,
      data.contextSnapshot ? JSON.stringify(data.contextSnapshot) : null,
      data.finalOutput || null,
      data.startedAt || null,
      data.completedAt || null,
      data.taskId || null,
      data.origin || 'chat',
      data.agentId || null,
      data.triggeredByMessageId || null
    ];

    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async update(id: string, tenantId: string, data: Partial<ITaskRunRecord>): Promise<ITaskRunRecord | null> {
    const updates: string[] = [];
    const values: any[] = [id, tenantId];
    let paramIndex = 3;

    const fields: Record<string, string> = {
      parentRunId: 'parent_run_id',
      userInput: 'user_input',
      intentSummary: 'intent_summary',
      executionMode: 'execution_mode',
      classifierConfidence: 'classifier_confidence',
      sopTemplateId: 'sop_template_id',
      status: 'status',
      totalSteps: 'total_steps',
      completedSteps: 'completed_steps',
      failedSteps: 'failed_steps',
      iterationCount: 'iteration_count',
      errorCount: 'error_count',
      contextSnapshot: 'context_snapshot',
      finalOutput: 'final_output',
      startedAt: 'started_at',
      completedAt: 'completed_at',
      taskId: 'task_id',
      origin: 'origin',
      agentId: 'agent_id',
      triggeredByMessageId: 'triggered_by_message_id'
    };

    for (const [key, columnName] of Object.entries(fields)) {
      if (data[key as keyof ITaskRunRecord] !== undefined) {
        updates.push(`${columnName} = $${paramIndex++}`);
        const val = data[key as keyof ITaskRunRecord];
        if (key === 'contextSnapshot') {
          values.push(val ? JSON.stringify(val) : null);
        } else if (key === 'startedAt' || key === 'completedAt') {
          values.push(val ? new Date(val as Date).toISOString() : null);
        } else {
          values.push(val);
        }
      }
    }

    if (updates.length === 0) return null;

    const query = `
      UPDATE opsn_task_runs
      SET ${updates.join(', ')}, updated_at = NOW()
      WHERE id = $1 AND tenant_id = $2
      RETURNING 
        id, tenant_id AS "tenantId", created_by AS "createdBy", parent_run_id AS "parentRunId",
        user_input AS "userInput", intent_summary AS "intentSummary", execution_mode AS "executionMode",
        classifier_confidence AS "classifierConfidence", sop_template_id AS "sopTemplateId", status,
        total_steps AS "totalSteps", completed_steps AS "completedSteps", failed_steps AS "failedSteps",
        iteration_count AS "iterationCount", error_count AS "errorCount", context_snapshot AS "contextSnapshot",
        final_output AS "finalOutput", started_at AS "startedAt", completed_at AS "completedAt",
        created_at AS "createdAt", updated_at AS "updatedAt",
        task_id AS "taskId", origin, agent_id AS "agentId", triggered_by_message_id AS "triggeredByMessageId"
    `;

    const res = await DatabasePool.query(query, values);
    return res.rows[0] || null;
  }

  public static async findById(id: string, tenantId: string): Promise<ITaskRunRecord | null> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", created_by AS "createdBy", parent_run_id AS "parentRunId",
        user_input AS "userInput", intent_summary AS "intentSummary", execution_mode AS "executionMode",
        classifier_confidence AS "classifierConfidence", sop_template_id AS "sopTemplateId", status,
        total_steps AS "totalSteps", completed_steps AS "completedSteps", failed_steps AS "failedSteps",
        iteration_count AS "iterationCount", error_count AS "errorCount", context_snapshot AS "contextSnapshot",
        final_output AS "finalOutput", started_at AS "startedAt", completed_at AS "completedAt",
        created_at AS "createdAt", updated_at AS "updatedAt",
        task_id AS "taskId", origin, agent_id AS "agentId", triggered_by_message_id AS "triggeredByMessageId"
      FROM opsn_task_runs
      WHERE id = $1 AND tenant_id = $2
    `;
    const res = await DatabasePool.query(query, [id, tenantId]);
    return res.rows[0] || null;
  }

  public static async list(tenantId: string): Promise<ITaskRunRecord[]> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", created_by AS "createdBy", parent_run_id AS "parentRunId",
        user_input AS "userInput", intent_summary AS "intentSummary", execution_mode AS "executionMode",
        classifier_confidence AS "classifierConfidence", sop_template_id AS "sopTemplateId", status,
        total_steps AS "totalSteps", completed_steps AS "completedSteps", failed_steps AS "failedSteps",
        iteration_count AS "iterationCount", error_count AS "errorCount", context_snapshot AS "contextSnapshot",
        final_output AS "finalOutput", started_at AS "startedAt", completed_at AS "completedAt",
        created_at AS "createdAt", updated_at AS "updatedAt",
        task_id AS "taskId", origin, agent_id AS "agentId", triggered_by_message_id AS "triggeredByMessageId"
      FROM opsn_task_runs
      WHERE tenant_id = $1
      ORDER BY created_at DESC
    `;
    const res = await DatabasePool.query(query, [tenantId]);
    return res.rows;
  }
}
