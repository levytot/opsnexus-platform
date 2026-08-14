import { DatabasePool } from '../pg-pool';

export interface IApprovalRecord {
  id: string;
  tenantId: string;
  taskId: string; // Map task_run_id to taskId for TS compatibility
  triggerNode: string;
  triggerStepId?: string;
  triggerTool?: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  guardReason: string;
  requestedArgs?: any;
  snapshotState?: any;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  decidedBy?: string;
  decisionComment?: string;
  decidedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export class ApprovalRepository {
  public static async create(data: Omit<IApprovalRecord, 'id' | 'status' | 'decidedBy' | 'decisionComment' | 'decidedAt' | 'createdAt' | 'updatedAt'>): Promise<IApprovalRecord> {
    const query = `
      INSERT INTO opsn_approvals (
        tenant_id, task_run_id, trigger_node, trigger_step_id, trigger_tool,
        risk_level, guard_reason, requested_args, snapshot_state, expires_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING 
        id, tenant_id AS "tenantId", task_run_id AS "taskId", trigger_node AS "triggerNode",
        trigger_step_id AS "triggerStepId", trigger_tool AS "triggerTool",
        risk_level AS "riskLevel", guard_reason AS "guardReason",
        requested_args AS "requestedArgs", snapshot_state AS "snapshotState",
        status, decided_by AS "decidedBy", decision_comment AS "decisionComment",
        decided_at AS "decidedAt", expires_at AS "expiresAt",
        created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const values = [
      data.tenantId, data.taskId, data.triggerNode, data.triggerStepId || null, data.triggerTool || null,
      data.riskLevel, data.guardReason,
      data.requestedArgs ? JSON.stringify(data.requestedArgs) : null,
      data.snapshotState ? JSON.stringify(data.snapshotState) : null,
      data.expiresAt || null
    ];
    
    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async updateStatus(id: string, status: 'approved' | 'rejected', decidedBy?: string, decisionComment?: string): Promise<IApprovalRecord | null> {
    const query = `
      UPDATE opsn_approvals
      SET status = $2, decided_by = $3, decision_comment = $4, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND status = 'pending'
      RETURNING
        id, tenant_id AS "tenantId", task_run_id AS "taskId", trigger_node AS "triggerNode",
        trigger_step_id AS "triggerStepId", trigger_tool AS "triggerTool",
        risk_level AS "riskLevel", guard_reason AS "guardReason",
        requested_args AS "requestedArgs", snapshot_state AS "snapshotState",
        status, decided_by AS "decidedBy", decision_comment AS "decisionComment",
        decided_at AS "decidedAt", expires_at AS "expiresAt",
        created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const res = await DatabasePool.query(query, [id, status, decidedBy || null, decisionComment || null]);
    return res.rows[0] || null;
  }

  public static async findAllWithTaskInfo(): Promise<any[]> {
    const query = `
      SELECT 
        a.id, a.tenant_id AS "tenantId", a.task_run_id AS "taskId", a.trigger_node AS "triggerNode",
        a.trigger_step_id AS "triggerStepId", a.trigger_tool AS "triggerTool",
        a.risk_level AS "riskLevel", a.guard_reason AS "guardReason",
        a.requested_args AS "requestedArgs", a.snapshot_state AS "snapshotState",
        a.status, a.decided_by AS "decidedBy", a.decision_comment AS "decisionComment",
        a.decided_at AS "decidedAt", a.expires_at AS "expiresAt",
        a.created_at AS "createdAt", a.updated_at AS "updatedAt",
        t.user_input, t.id as "task_id"
      FROM opsn_approvals a
      LEFT JOIN opsn_task_runs t ON a.task_run_id = t.id
      ORDER BY a.created_at DESC
    `;
    const res = await DatabasePool.query(query);
    return res.rows;
  }

  public static async findByIdAndTenant(id: string, tenantId: string): Promise<any | null> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", task_run_id AS "taskId", trigger_node AS "triggerNode",
        trigger_step_id AS "triggerStepId", trigger_tool AS "triggerTool",
        risk_level AS "riskLevel", guard_reason AS "guardReason",
        requested_args AS "requestedArgs", snapshot_state AS "snapshotState",
        status, decided_by AS "decidedBy", decision_comment AS "decisionComment",
        decided_at AS "decidedAt", expires_at AS "expiresAt",
        created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_approvals 
      WHERE id = $1 AND tenant_id = $2
    `;
    const res = await DatabasePool.query(query, [id, tenantId]);
    return res.rows[0] || null;
  }

  public static async countPendingByTaskId(taskId: string): Promise<number> {
    const query = `SELECT count(*) as count FROM opsn_approvals WHERE task_run_id = $1 AND status = 'pending'`;
    const res = await DatabasePool.query(query, [taskId]);
    return parseInt(res.rows[0].count, 10);
  }

  public static async rejectPendingByTaskId(taskId: string, reason: string): Promise<void> {
    const query = `
      UPDATE opsn_approvals
      SET status = 'rejected', decision_comment = $2, decided_at = CURRENT_TIMESTAMP
      WHERE task_run_id = $1 AND status = 'pending'
    `;
    await DatabasePool.query(query, [taskId, reason]);
  }
}
