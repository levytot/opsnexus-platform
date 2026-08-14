-- Migration: 016_create_opsn_mcp_tools.sql

CREATE TABLE opsn_mcp_tools (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    system_id       UUID            NOT NULL REFERENCES opsn_mcp_systems(id) ON DELETE CASCADE,
    tenant_id       UUID            REFERENCES opsn_tenants(id),

    name            VARCHAR(128)    NOT NULL,                 -- "restart_pod"
    description     TEXT,
    input_schema    JSONB           NOT NULL DEFAULT '{}',    -- JSON Schema
    output_schema   JSONB,

    -- ── 元数据 ──
    is_destructive  BOOLEAN         NOT NULL DEFAULT false,   -- 是否破坏性操作
    requires_approval BOOLEAN       NOT NULL DEFAULT false,   -- 是否强制审批
    category        VARCHAR(32),                              -- "read" / "write" / "admin"

    discovered_at   TIMESTAMPTZ     NOT NULL DEFAULT now(),   -- 最近一次发现时间
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),

    UNIQUE (system_id, name)
);

CREATE INDEX idx_opsn_mcp_tools_system ON opsn_mcp_tools (system_id);
