-- Migration: 008_create_opsn_mcp_systems.sql

CREATE TABLE opsn_mcp_systems (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            REFERENCES opsn_tenants(id),   -- NULL = 全局共享

    name            VARCHAR(64)     NOT NULL,                 -- "kubernetes"
    display_name    VARCHAR(128)    NOT NULL,                 -- "Kubernetes 集群"
    description     TEXT,
    url             VARCHAR(512)    NOT NULL,                 -- MCP Server SSE 端点
    auth_type       VARCHAR(16)     NOT NULL DEFAULT 'none'
                                    CHECK (auth_type IN ('none','bearer','mtls')),
    auth_config     JSONB,                                    -- 加密存储的认证配置

    -- ── 连接配置 ──
    timeout_ms      INT             NOT NULL DEFAULT 30000,
    max_retries     INT             NOT NULL DEFAULT 3,
    heartbeat_interval_ms INT       NOT NULL DEFAULT 60000,

    -- ── 状态 ──
    status          VARCHAR(16)     NOT NULL DEFAULT 'active'
                                    CHECK (status IN ('active','inactive','unhealthy')),
    last_heartbeat_at TIMESTAMPTZ,
    last_error      TEXT,

    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),

    UNIQUE (tenant_id, name)
);

-- NULL tenant_id 的全局系统
CREATE UNIQUE INDEX idx_opsn_mcp_systems_global ON opsn_mcp_systems (name)
    WHERE tenant_id IS NULL;
