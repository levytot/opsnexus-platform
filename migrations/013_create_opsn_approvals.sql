-- Migration: 013_create_opsn_approvals.sql

CREATE TABLE opsn_approvals (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id),
    task_run_id     UUID            NOT NULL REFERENCES opsn_task_runs(id) ON DELETE CASCADE,

    -- ── 触发上下文 ──
    trigger_node    VARCHAR(64)     NOT NULL,                 -- 触发审批的节点
    trigger_step_id VARCHAR(64),                              -- 确定性 步骤 ID
    trigger_tool    VARCHAR(128),                             -- 工具名
    risk_level      VARCHAR(16)     NOT NULL
                                    CHECK (risk_level IN ('LOW','MEDIUM','HIGH','CRITICAL')),
    guard_reason    TEXT            NOT NULL,                 -- 拦截原因

    -- ── 审批内容 ──
    requested_args  JSONB,                                    -- 待审批的工具参数
    snapshot_state  JSONB,                                    -- 挂起时的状态快照

    -- ── 审批结果 ──
    status          VARCHAR(16)     NOT NULL DEFAULT 'pending'
                                    CHECK (status IN ('pending','approved','rejected','expired')),
    decided_by      UUID            REFERENCES opsn_users(id),
    decision_comment TEXT,
    decided_at      TIMESTAMPTZ,
    expires_at      TIMESTAMPTZ,                              -- 审批超时时间

    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now()
);

CREATE INDEX idx_opsn_approvals_pending ON opsn_approvals (tenant_id, status) WHERE status = 'pending';
CREATE INDEX idx_opsn_approvals_task_run ON opsn_approvals (task_run_id);
