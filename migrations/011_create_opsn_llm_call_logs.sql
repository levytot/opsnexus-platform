-- Migration: 011_create_opsn_llm_call_logs.sql

CREATE TABLE opsn_llm_call_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL,
    task_run_id     UUID            REFERENCES opsn_task_runs(id) ON DELETE SET NULL,

    -- ── 调用信息 ──
    node_name       VARCHAR(64)     NOT NULL,                 -- "classifier" / "reason"
    provider        VARCHAR(32)     NOT NULL,                 -- "openai" / "anthropic"
    model           VARCHAR(64)     NOT NULL,                 -- "gpt-4o"
    call_type       VARCHAR(16)     NOT NULL DEFAULT 'chat'
                                    CHECK (call_type IN ('chat','tool_call','embedding')),

    -- ── Token 统计 ──
    prompt_tokens   INT             NOT NULL DEFAULT 0,
    completion_tokens INT           NOT NULL DEFAULT 0,
    total_tokens    INT             NOT NULL DEFAULT 0,

    -- ── 耗时 ──
    duration_ms     INT             NOT NULL,
    status          VARCHAR(16)     NOT NULL DEFAULT 'success'
                                    CHECK (status IN ('success','error','timeout')),
    error_message   TEXT,

    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now()
);

CREATE INDEX idx_llm_logs_tenant_time ON opsn_llm_call_logs (tenant_id, created_at DESC);
CREATE INDEX idx_llm_logs_task_run ON opsn_llm_call_logs (task_run_id) WHERE task_run_id IS NOT NULL;
