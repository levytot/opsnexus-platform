-- Migration: 017_create_opsn_sessions_and_update_tasks.sql

CREATE TABLE opsn_sessions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id),
    title           TEXT,
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now()
);

CREATE INDEX idx_opsn_sessions_tenant ON opsn_sessions (tenant_id, created_at DESC);

-- Update tasks table
ALTER TABLE opsn_tasks
    ADD COLUMN session_id UUID REFERENCES opsn_sessions(id),
    ADD COLUMN parent_task_id UUID REFERENCES opsn_tasks(id);

CREATE INDEX idx_opsn_tasks_session ON opsn_tasks (session_id);
CREATE INDEX idx_opsn_tasks_parent ON opsn_tasks (parent_task_id);

COMMENT ON TABLE opsn_sessions IS 'Conversation sessions grouping multiple related tasks together';
COMMENT ON COLUMN opsn_tasks.session_id IS 'Link to the conversation session';
COMMENT ON COLUMN opsn_tasks.parent_task_id IS 'Link to the parent task if this is a follow-up action';
