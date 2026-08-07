-- Migration: 018_create_opsn_agent_profiles.sql

CREATE TABLE opsn_agent_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES opsn_tenants(id),
    name VARCHAR(128) NOT NULL,
    description TEXT,
    system_prompt TEXT NOT NULL,
    allowed_mcp_systems JSONB,
    status VARCHAR(32) DEFAULT 'active',
    created_by UUID REFERENCES opsn_users(id),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_opsn_agent_profiles_tenant ON opsn_agent_profiles(tenant_id);

ALTER TABLE opsn_tasks
    ADD COLUMN agent_profile_id UUID REFERENCES opsn_agent_profiles(id);

COMMENT ON TABLE opsn_agent_profiles IS 'Defines personas, system prompts, and tool boundaries for agents';
