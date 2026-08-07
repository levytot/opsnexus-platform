-- Migration: 020_create_opsn_task_checkpoints.sql

CREATE TABLE opsn_task_checkpoints (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id         UUID NOT NULL REFERENCES opsn_tasks(id) ON DELETE CASCADE,
    
    -- ── 核心状态 ──
    status          VARCHAR(16) NOT NULL CHECK (status IN ('running', 'waiting_for_user', 'completed', 'failed')),
    current_node    VARCHAR(64),                              -- 当前执行到的节点
    
    -- ── 完整的上下文快照（断点恢复的核心） ──
    -- 包含完整的对话历史 (Messages)、中间变量、执行计划等
    -- 建议直接存 JSONB，恢复时直接反序列化到 Agent 内存
    context_snapshot JSONB NOT NULL,                          
    
    -- ── 挂起原因（当 status = 'waiting_for_user' 时） ──
    interrupt_reason TEXT,                                    -- 例如: "需要用户确认支付金额"
    
    -- ── 元数据 ──
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 保证一个任务在任意时刻只有一个活跃的 checkpoint
CREATE UNIQUE INDEX idx_active_checkpoint ON opsn_task_checkpoints (task_id) WHERE status = 'running' OR status = 'waiting_for_user';

COMMENT ON TABLE opsn_task_checkpoints IS 'Agent 执行状态的内存快照，专用于断点续传';