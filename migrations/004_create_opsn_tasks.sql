-- Migration: 004_create_opsn_tasks.sql

CREATE TABLE opsn_tasks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id),
    created_by      UUID            REFERENCES opsn_users(id),
    session_id      UUID,                                     -- 会话ID
    parent_task_id  UUID,                                     -- 父任务ID（如有关联）

    -- ── 意图 ──
    user_input      TEXT            NOT NULL,                 -- 用户原始自然语言
    intent_summary  TEXT,                                     -- LLM 分类后的意图摘要

    -- ── 路由决策 ──
    execution_mode  VARCHAR(16)     NOT NULL DEFAULT 'pending'
                                    CHECK (execution_mode IN (
                                        'pending',            -- 尚未分类
                                        'deterministic',      -- YAML 流水线
                                        'autonomous',         -- ReAct Agent
                                        'clarify'             -- 反问用户
                                    )),
    classifier_confidence   NUMERIC(4,3),                    -- 0.000 ~ 1.000
    matched_sop_id  UUID,                                     -- 命中的 SOP 模板

    -- ── 状态 ──
    status          VARCHAR(20)     NOT NULL DEFAULT 'pending'
                                    CHECK (status IN (
                                        'pending',            -- 已创建，未执行
                                        'running',            -- 执行中
                                        'suspended',          -- HITL 挂起
                                        'completed',          -- 成功完成
                                        'failed',             -- 失败
                                        'cancelled',          -- 用户取消
                                        'timeout'             -- 超时
                                    )),

    -- ── 执行统计 ──
    total_steps     INT             NOT NULL DEFAULT 0,       -- 确定性: 步骤总数
    completed_steps INT             NOT NULL DEFAULT 0,
    failed_steps    INT             NOT NULL DEFAULT 0,
    iteration_count INT             NOT NULL DEFAULT 0,       -- ReAct: 推理轮次
    error_count     INT             NOT NULL DEFAULT 0,       -- 全局错误计数

    -- ── 上下文快照 ──
    context_snapshot JSONB,                                   -- contextMap 最终快照
    final_output    TEXT,                                     -- 最终输出 / 报告

    -- ── 时间线 ──
    started_at      TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now()
);

-- 高频查询索引
CREATE INDEX idx_opsn_tasks_tenant_status  ON opsn_tasks (tenant_id, status);
CREATE INDEX idx_opsn_tasks_tenant_created ON opsn_tasks (tenant_id, created_at DESC);
CREATE INDEX idx_opsn_tasks_status         ON opsn_tasks (status) WHERE status IN ('running','suspended');
CREATE INDEX idx_opsn_tasks_sop            ON opsn_tasks (matched_sop_id) WHERE matched_sop_id IS NOT NULL;
CREATE INDEX idx_opsn_tasks_session        ON opsn_tasks (session_id);
CREATE INDEX idx_opsn_tasks_parent         ON opsn_tasks (parent_task_id);

COMMENT ON TABLE opsn_tasks IS '任务主表，一次用户请求 = 一条 task 记录';
