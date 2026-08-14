-- Migration: 007_create_opsn_tasks.sql

CREATE TABLE opsn_tasks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id),
    created_by      UUID            REFERENCES opsn_users(id),

    -- ── 身份 ──
    name            VARCHAR(128)    NOT NULL,
    description     TEXT,

    -- ── 目标 ──
    objective       TEXT            NOT NULL,

    -- ── 执行方案 ──
    execution_mode  VARCHAR(16)     NOT NULL DEFAULT 'pending'
                    CHECK (execution_mode IN (
                        'pending',
                        'deterministic',
                        'autonomous'
                    )),
    sop_template_id UUID            REFERENCES opsn_sop_templates(id),
    agent_id        UUID            REFERENCES opsn_agents(id),

    -- ── 输入定义 ──
    default_inputs  JSONB           NOT NULL DEFAULT '{}',

    -- ── 执行约束 ──
    timeout_seconds INT             NOT NULL DEFAULT 300,
    max_retries     INT             NOT NULL DEFAULT 0,
    risk_level      VARCHAR(16)     NOT NULL DEFAULT 'LOW'
                    CHECK (risk_level IN ('LOW','MEDIUM','HIGH','CRITICAL')),

    -- ── 状态 ──
    status          VARCHAR(16)     NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','disabled','archived')),

    -- ── 统计 ──
    run_count       INT             NOT NULL DEFAULT 0,
    last_run_at     TIMESTAMPTZ,
    last_run_id     UUID,

    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now()
);

CREATE INDEX idx_tasks_tenant ON opsn_tasks (tenant_id, status);
CREATE INDEX idx_tasks_sop ON opsn_tasks (sop_template_id) WHERE sop_template_id IS NOT NULL;

COMMENT ON TABLE opsn_tasks IS '任务/预设注册表：定义具体的任务模板、绑定的SOP与固定参数预设';
COMMENT ON COLUMN opsn_tasks.last_run_id IS '最近一次运行的实例 ID';
COMMENT ON COLUMN opsn_tasks.default_inputs IS '预设的 SOP 参数输入值，键值对符合关联 SOP 的 inputs_schema';
