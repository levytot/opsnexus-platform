-- Migration: 010_create_opsn_task_runs.sql

CREATE TABLE opsn_task_runs (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID            NOT NULL REFERENCES opsn_tenants(id),
    created_by              UUID            REFERENCES opsn_users(id),
    parent_run_id           UUID            REFERENCES opsn_task_runs(id) ON DELETE SET NULL,

    -- ── 意图 ──
    user_input              TEXT            NOT NULL,
    intent_summary          TEXT,

    -- ── 路由决策 ──
    execution_mode          VARCHAR(16)     NOT NULL DEFAULT 'pending'
                                            CHECK (execution_mode IN (
                                                'pending',
                                                'deterministic',
                                                'autonomous',
                                                'clarify'
                                            )),
    classifier_confidence   NUMERIC(4,3),
    sop_template_id         UUID            REFERENCES opsn_sop_templates(id) ON DELETE SET NULL,

    -- ── 状态 ──
    status                  VARCHAR(20)     NOT NULL DEFAULT 'pending'
                                            CHECK (status IN (
                                                'pending',
                                                'running',
                                                'suspended',
                                                'completed',
                                                'failed',
                                                'cancelled',
                                                'timeout'
                                            )),

    -- ── 执行统计 ──
    total_steps             INT             NOT NULL DEFAULT 0,
    completed_steps         INT             NOT NULL DEFAULT 0,
    failed_steps            INT             NOT NULL DEFAULT 0,
    iteration_count         INT             NOT NULL DEFAULT 0,
    error_count             INT             NOT NULL DEFAULT 0,

    -- ── 上下文快照与输入 ──
    context_snapshot        JSONB,
    final_output            TEXT,
    default_inputs          JSONB           NOT NULL DEFAULT '{}',

    -- ── 时间线 ──
    started_at              TIMESTAMPTZ,
    completed_at            TIMESTAMPTZ,
    created_at              TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ     NOT NULL DEFAULT now(),

    -- ── 关联 ──
    task_id                 UUID            REFERENCES opsn_tasks(id) ON DELETE SET NULL,
    origin                  VARCHAR(16)     NOT NULL DEFAULT 'chat'
                                            CHECK (origin IN ('chat','manual','schedule','api')),
    agent_id                UUID            REFERENCES opsn_agents(id) ON DELETE SET NULL,
    triggered_by_message_id UUID            REFERENCES opsn_chat_messages(id) ON DELETE SET NULL
);

-- Recreate indices on task_runs
CREATE INDEX idx_task_runs_tenant_status ON opsn_task_runs (tenant_id, status);
CREATE INDEX idx_task_runs_tenant_created ON opsn_task_runs (tenant_id, created_at DESC);
CREATE INDEX idx_task_runs_status ON opsn_task_runs (status) WHERE status IN ('running','suspended');
CREATE INDEX idx_task_runs_task ON opsn_task_runs (task_id) WHERE task_id IS NOT NULL;
CREATE INDEX idx_task_runs_parent ON opsn_task_runs (parent_run_id) WHERE parent_run_id IS NOT NULL;

-- Add circular foreign key link on opsn_chat_messages to point to opsn_task_runs
ALTER TABLE opsn_chat_messages
    ADD CONSTRAINT fk_chat_messages_task_run
    FOREIGN KEY (task_run_id) REFERENCES opsn_task_runs(id) ON DELETE SET NULL;

-- Add circular foreign key link on opsn_tasks to point to opsn_task_runs
ALTER TABLE opsn_tasks
    ADD CONSTRAINT fk_tasks_last_run
    FOREIGN KEY (last_run_id) REFERENCES opsn_task_runs(id) ON DELETE SET NULL;

COMMENT ON TABLE opsn_task_runs IS '任务运行实例表：单次触发执行的具体记录';
COMMENT ON COLUMN opsn_task_runs.task_id IS '所关联的任务定义注册表 (NULL = 纯动态/无预设的任务运行)';
COMMENT ON COLUMN opsn_task_runs.parent_run_id IS '父运行实例 ID（用于子工作流/子运行追踪）';
COMMENT ON COLUMN opsn_task_runs.sop_template_id IS '命中的 SOP 模板 ID（如果是从预设任务启动，则冗余存储以作快照；如果是 Ad-hoc 运行，则直接指向 SOP）';
COMMENT ON COLUMN opsn_task_runs.triggered_by_message_id IS '触发本次运行的具体Chat Message';
COMMENT ON COLUMN opsn_task_runs.default_inputs IS '预设的 SOP 参数输入值，键值对符合关联 SOP 的 inputs_schema';
