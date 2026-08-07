-- Migration: 007_create_opsn_task_events.sql

CREATE TABLE opsn_task_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id),
    task_id         UUID            NOT NULL REFERENCES opsn_tasks(id) ON DELETE CASCADE,

    event_type      VARCHAR(32)     NOT NULL
                                    CHECK (event_type IN (
                                        'created',
                                        'classified',          -- 分类完成
                                        'started',
                                        'step_started',
                                        'step_completed',
                                        'step_failed',
                                        'hitl_requested',      -- 审批发起
                                        'hitl_resolved',       -- 审批完成
                                        'resumed',             -- 断点恢复
                                        'completed',
                                        'failed',
                                        'cancelled',
                                        'timeout'
                                    )),
    payload         JSONB           NOT NULL DEFAULT '{}',    -- 事件附加数据
    emitted_by      VARCHAR(64),                              -- 触发源（节点名 / 用户 ID）
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now()
);

-- 追加写入，按时间分区（可选）
CREATE INDEX idx_opsn_task_events_task ON opsn_task_events (task_id, created_at);
CREATE INDEX idx_opsn_task_events_type ON opsn_task_events (tenant_id, event_type, created_at DESC);
