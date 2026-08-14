-- Migration: 019_create_triggers.sql

CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply updated_at trigger to all relevant tables
DO $$
DECLARE t TEXT;
BEGIN
    FOR t IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename IN (
              'opsn_tenants','opsn_users','opsn_tasks','opsn_task_runs',
              'opsn_chats','opsn_agents','opsn_approvals','opsn_mcp_systems',
              'opsn_mcp_tools','opsn_sop_templates','opsn_tenant_configs'
          )
    LOOP
        EXECUTE format(
            'CREATE TRIGGER trg_%s_updated_at
             BEFORE UPDATE ON %I
             FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at()',
            t, t
        );
    END LOOP;
END $$;

CREATE OR REPLACE FUNCTION fn_task_status_event()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO opsn_task_events (tenant_id, task_run_id, event_type, payload, emitted_by)
        VALUES (
            NEW.tenant_id,
            NEW.id,
            CASE NEW.status
                WHEN 'running'   THEN 'started'
                WHEN 'suspended' THEN 'hitl_requested'
                WHEN 'completed' THEN 'completed'
                WHEN 'failed'    THEN 'failed'
                WHEN 'cancelled' THEN 'cancelled'
                WHEN 'timeout'   THEN 'timeout'
                ELSE 'status_changed'
            END,
            jsonb_build_object('from', OLD.status, 'to', NEW.status),
            'system'
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_opsn_tasks_status_event
    AFTER UPDATE OF status ON opsn_task_runs
    FOR EACH ROW EXECUTE FUNCTION fn_task_status_event();
