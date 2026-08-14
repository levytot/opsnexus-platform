-- Migration: 005_create_opsn_agent_access.sql

CREATE TABLE opsn_agent_access (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID    NOT NULL REFERENCES opsn_tenants(id),
    agent_id        UUID    NOT NULL REFERENCES opsn_agents(id) ON DELETE CASCADE,

    -- ── 授权主体（三选一）──
    user_id         UUID    REFERENCES opsn_users(id),
    role_name       VARCHAR(64),
    grant_all       BOOLEAN NOT NULL DEFAULT false,

    -- ── 权限级别 ──
    permission      VARCHAR(16) NOT NULL DEFAULT 'use'
                    CHECK (permission IN ('use','manage')),

    -- ── 约束 ──
    expires_at      TIMESTAMPTZ,
    max_daily_calls INT,

    created_by      UUID    REFERENCES opsn_users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (agent_id, user_id, permission),
    UNIQUE (agent_id, role_name, permission)
);

CREATE INDEX idx_agent_access_agent ON opsn_agent_access (agent_id);
CREATE INDEX idx_agent_access_user ON opsn_agent_access (tenant_id, user_id);
CREATE INDEX idx_agent_access_role ON opsn_agent_access (tenant_id, role_name);

COMMENT ON TABLE opsn_agent_access IS 'Agent 访问控制：谁能用、什么权限、什么约束';
