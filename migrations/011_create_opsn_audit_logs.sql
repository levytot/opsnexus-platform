-- Migration: 011_create_opsn_audit_logs.sql

CREATE TABLE opsn_audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL,                 -- 不建外键，防级联影响

    -- ── 谁 ──
    actor_type      VARCHAR(16)     NOT NULL
                                    CHECK (actor_type IN ('user','agent','system')),
    actor_id        UUID,                                     -- user_id 或 NULL
    actor_name      VARCHAR(128),

    -- ── 做了什么 ──
    action          VARCHAR(64)     NOT NULL,                 -- "task.create" / "tool.execute"
    resource_type   VARCHAR(32)     NOT NULL,                 -- "task" / "approval" / "mcp_tool"
    resource_id     UUID,

    -- ── 上下文 ──
    task_id         UUID,
    ip_address      INET,
    user_agent      VARCHAR(256),
    detail          JSONB           NOT NULL DEFAULT '{}',    -- 请求/响应摘要

    -- ── 结果 ──
    result          VARCHAR(16)     NOT NULL DEFAULT 'success'
                                    CHECK (result IN ('success','failure','denied')),
    error_code      VARCHAR(16),

    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now()
    -- 无 updated_at，追加写入不可变
);

-- 按时间范围查询（审计追溯）
CREATE INDEX idx_audit_tenant_time ON opsn_audit_logs (tenant_id, created_at DESC);
CREATE INDEX idx_audit_task        ON opsn_audit_logs (task_id) WHERE task_id IS NOT NULL;
CREATE INDEX idx_audit_action      ON opsn_audit_logs (tenant_id, action, created_at DESC);

-- 可选：按月分区
-- CREATE TABLE opsn_audit_logs (...) PARTITION BY RANGE (created_at);
