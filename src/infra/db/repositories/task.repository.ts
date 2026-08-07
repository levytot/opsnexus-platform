import { DatabasePool } from '../pg-pool';

export interface ITaskRecord {
  id: string;
  tenantId: string;
  sessionId?: string;
  parentTaskId?: string;
  agentProfileId?: string;
  goal: string;
  status: string;
  taskType?: string;
  executionMode?: string;
  intentSummary?: string;
  classifierConfidence?: number;
  matchedSopId?: string;
  totalSteps: number;
  completedSteps: number;
  failedSteps: number;
  iterationCount: number;
  errorCount: number;
  contextSnapshot?: any;
  startedAt?: Date;
  completedAt?: Date;
  requiresApproval: boolean;
  result?: any;
  createdAt: Date;
  updatedAt: Date;
}

export class TaskRepository {
  public static async create(tenantId: string, goal: string, sessionId?: string, parentTaskId?: string, agentProfileId?: string, taskType: string = 'BACKGROUND'): Promise<ITaskRecord> {
    const query = `
      INSERT INTO opsn_tasks (tenant_id, user_input, status, execution_mode, session_id, parent_task_id, agent_profile_id, task_type)
      VALUES ($1, $2, 'pending', 'pending', $3, $4, $5, $6)
      RETURNING
        id, tenant_id AS "tenantId", session_id AS "sessionId", parent_task_id AS "parentTaskId", agent_profile_id AS "agentProfileId", user_input AS "goal", status, task_type AS "taskType",
        execution_mode AS "executionMode",
        intent_summary AS "intentSummary", classifier_confidence AS "classifierConfidence", matched_sop_id AS "matchedSopId",
        total_steps AS "totalSteps", completed_steps AS "completedSteps", failed_steps AS "failedSteps",
        iteration_count AS "iterationCount", error_count AS "errorCount",
        context_snapshot AS "contextSnapshot", started_at AS "startedAt", completed_at AS "completedAt",
        final_output AS "result", created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const res = await DatabasePool.query(query, [tenantId, goal, sessionId || null, parentTaskId || null, agentProfileId || null, taskType]);
    const row = res.rows[0];
    return { ...row, requiresApproval: false };
  }

  public static async findBySessionId(sessionId: string): Promise<ITaskRecord[]> {
    const query = `
      SELECT
        id, tenant_id AS "tenantId", session_id AS "sessionId", parent_task_id AS "parentTaskId", agent_profile_id AS "agentProfileId", user_input AS "goal", status, task_type AS "taskType",
        execution_mode AS "executionMode",
        intent_summary AS "intentSummary", classifier_confidence AS "classifierConfidence", matched_sop_id AS "matchedSopId",
        total_steps AS "totalSteps", completed_steps AS "completedSteps", failed_steps AS "failedSteps",
        iteration_count AS "iterationCount", error_count AS "errorCount",
        context_snapshot AS "contextSnapshot", started_at AS "startedAt", completed_at AS "completedAt",
        final_output AS "result", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_tasks
      WHERE session_id = $1
      ORDER BY created_at ASC
    `;
    const res = await DatabasePool.query(query, [sessionId]);
    return res.rows.map(row => ({ ...row, requiresApproval: false }));
  }

  public static async findAll(taskType?: string): Promise<ITaskRecord[]> {
    let query = `
      SELECT
        id, tenant_id AS "tenantId", session_id AS "sessionId", parent_task_id AS "parentTaskId", agent_profile_id AS "agentProfileId", user_input AS "goal", status, task_type AS "taskType",
        execution_mode AS "executionMode",
        intent_summary AS "intentSummary", classifier_confidence AS "classifierConfidence", matched_sop_id AS "matchedSopId",
        total_steps AS "totalSteps", completed_steps AS "completedSteps", failed_steps AS "failedSteps",
        iteration_count AS "iterationCount", error_count AS "errorCount",
        context_snapshot AS "contextSnapshot", started_at AS "startedAt", completed_at AS "completedAt",
        final_output AS "result", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_tasks
    `;
    const params: any[] = [];
    
    if (taskType) {
      query += ` WHERE task_type = $1`;
      params.push(taskType);
    }
    
    query += ` ORDER BY created_at DESC`;
    
    const res = await DatabasePool.query(query, params);
    return res.rows.map(row => ({ ...row, requiresApproval: false }));
  }

  public static async findById(id: string, tenantId: string): Promise<ITaskRecord | null> {
    const query = `
      SELECT
        id, tenant_id AS "tenantId", session_id AS "sessionId", parent_task_id AS "parentTaskId", agent_profile_id AS "agentProfileId", user_input AS "goal", status, task_type AS "taskType",
        execution_mode AS "executionMode",
        intent_summary AS "intentSummary", classifier_confidence AS "classifierConfidence", matched_sop_id AS "matchedSopId",
        total_steps AS "totalSteps", completed_steps AS "completedSteps", failed_steps AS "failedSteps",
        iteration_count AS "iterationCount", error_count AS "errorCount",
        context_snapshot AS "contextSnapshot", started_at AS "startedAt", completed_at AS "completedAt",
        final_output AS "result", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_tasks
      WHERE id = $1 AND tenant_id = $2
    `;
    const res = await DatabasePool.query(query, [id, tenantId]);
    if (!res.rows[0]) return null;
    return { ...res.rows[0], requiresApproval: false };
  }

  public static async update(
    id: string,
    updates: {
      status?: string;
      executionMode?: string;
      intentSummary?: string;
      classifierConfidence?: number;
      matchedSopId?: string;
      totalSteps?: number;
      completedSteps?: number;
      failedSteps?: number;
      iterationCount?: number;
      errorCount?: number;
      contextSnapshot?: any;
      startedAt?: Date;
      completedAt?: Date;
      requiresApproval?: boolean;
      result?: any;
    }
  ): Promise<ITaskRecord | null> {
    const fields: string[] = [];
    const values: any[] = [id];
    let counter = 2;

    if (updates.status !== undefined) {
      fields.push(`status = $${counter++}`);
      values.push(updates.status.toLowerCase());
    }
    if (updates.executionMode !== undefined) {
      fields.push(`execution_mode = $${counter++}`);
      values.push(updates.executionMode);
    }
    if (updates.intentSummary !== undefined) {
      fields.push(`intent_summary = $${counter++}`);
      values.push(updates.intentSummary);
    }
    if (updates.classifierConfidence !== undefined) {
      fields.push(`classifier_confidence = $${counter++}`);
      values.push(updates.classifierConfidence);
    }
    if (updates.matchedSopId !== undefined) {
      fields.push(`matched_sop_id = $${counter++}`);
      values.push(updates.matchedSopId);
    }
    if (updates.totalSteps !== undefined) {
      fields.push(`total_steps = $${counter++}`);
      values.push(updates.totalSteps);
    }
    if (updates.completedSteps !== undefined) {
      fields.push(`completed_steps = $${counter++}`);
      values.push(updates.completedSteps);
    }
    if (updates.failedSteps !== undefined) {
      fields.push(`failed_steps = $${counter++}`);
      values.push(updates.failedSteps);
    }
    if (updates.iterationCount !== undefined) {
      fields.push(`iteration_count = $${counter++}`);
      values.push(updates.iterationCount);
    }
    if (updates.errorCount !== undefined) {
      fields.push(`error_count = $${counter++}`);
      values.push(updates.errorCount);
    }
    if (updates.contextSnapshot !== undefined) {
      fields.push(`context_snapshot = $${counter++}`);
      values.push(typeof updates.contextSnapshot === 'string' ? updates.contextSnapshot : JSON.stringify(updates.contextSnapshot));
    }
    if (updates.startedAt !== undefined) {
      fields.push(`started_at = $${counter++}`);
      values.push(updates.startedAt);
    }
    if (updates.completedAt !== undefined) {
      fields.push(`completed_at = $${counter++}`);
      values.push(updates.completedAt);
    }
    if (updates.result !== undefined) {
      fields.push(`final_output = $${counter++}`);
      values.push(typeof updates.result === 'string' ? updates.result : JSON.stringify(updates.result));
    }

    if (fields.length === 0) return this.findById(id, '');

    fields.push(`updated_at = CURRENT_TIMESTAMP`);

    const query = `
      UPDATE opsn_tasks
      SET ${fields.join(', ')}
      WHERE id = $1
      RETURNING
        id, tenant_id AS "tenantId", session_id AS "sessionId", parent_task_id AS "parentTaskId", agent_profile_id AS "agentProfileId", user_input AS "goal", status, task_type AS "taskType",
        execution_mode AS "executionMode",
        intent_summary AS "intentSummary", classifier_confidence AS "classifierConfidence", matched_sop_id AS "matchedSopId",
        total_steps AS "totalSteps", completed_steps AS "completedSteps", failed_steps AS "failedSteps",
        iteration_count AS "iterationCount", error_count AS "errorCount",
        context_snapshot AS "contextSnapshot", started_at AS "startedAt", completed_at AS "completedAt",
        final_output AS "result", created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    
    const res = await DatabasePool.query(query, values);
    if (!res.rows[0]) return null;
    return { ...res.rows[0], requiresApproval: updates.requiresApproval || false };
  }
}
