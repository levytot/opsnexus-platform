-- Migration: 004_create_opsn_agents.sql

CREATE TABLE opsn_agents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES opsn_tenants(id),
    name VARCHAR(128) NOT NULL,
    description TEXT,
    system_prompt TEXT NOT NULL,
    allowed_mcp_systems JSONB,
    status VARCHAR(32) DEFAULT 'active' CHECK (status IN ('active','disabled','archived')),
    created_by UUID REFERENCES opsn_users(id),
    
    slug            VARCHAR(64),
    avatar_url      VARCHAR(512),
    personality     JSONB NOT NULL DEFAULT '{}',
    max_tool_calls  INT   NOT NULL DEFAULT 20,
    max_iterations  INT   NOT NULL DEFAULT 10,
    model_provider  VARCHAR(64),
    model_name      VARCHAR(128),
    model_config    JSONB NOT NULL DEFAULT '{}',

    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),

    CONSTRAINT uq_agents_tenant_slug UNIQUE (tenant_id, slug)
);

CREATE INDEX idx_agents_tenant ON opsn_agents (tenant_id, status);

COMMENT ON TABLE opsn_agents IS 'Agent 定义：身份、人设、能力边界、模型配置（不含权限）';
