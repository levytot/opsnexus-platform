-- Migration: 012_create_opsn_tenant_configs.sql

CREATE TABLE opsn_tenant_configs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id) ON DELETE CASCADE,

    config_key      VARCHAR(64)     NOT NULL,                 -- "llm.provider"
    config_value    JSONB           NOT NULL,                 -- {"provider":"openai","model":"gpt-4o"}
    is_secret       BOOLEAN         NOT NULL DEFAULT false,   -- true 时 value 加密存储
    description     TEXT,

    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),

    UNIQUE (tenant_id, config_key)
);
