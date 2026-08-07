-- Migration: 005_create_opsn_execution_traces.sql

CREATE TABLE opsn_execution_traces (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id),
    task_id         UUID            NOT NULL REFERENCES opsn_tasks(id) ON DELETE CASCADE,

    -- ── 定位 ──
    seq             INT             NOT NULL,                 -- 步骤序号（任务内递增）
    mode            VARCHAR(16)     NOT NULL
                                    CHECK (mode IN ('deterministic','autonomous')),
    node_name       VARCHAR(64)     NOT NULL,                 -- 执行节点名

    -- ── 确定性模式字段 ──
    step_id         VARCHAR(64),                              -- SOP 步骤 ID (s0, s1...)
    system_name     VARCHAR(64),                              -- MCP 系统名
    tool_name       VARCHAR(128),                             -- 工具名
    tool_args       JSONB,                                    -- 调用参数（脱敏后）

    -- ── ReAct 模式字段 ──
    iteration       INT,                                      -- 推理轮次
    thought         TEXT,                                     -- LLM 思考过程

    -- ── 结果 ──
    status          VARCHAR(16)     NOT NULL DEFAULT 'running'
                                    CHECK (status IN ('running','success','failed','skipped')),
    result_summary  TEXT,                                     -- 结果摘要（截断至 4KB）
    error_message   TEXT,
    error_code      VARCHAR(16),

    -- ── 耗时 ──
    duration_ms     INT,
    started_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    completed_at    TIMESTAMPTZ
);

CREATE INDEX idx_traces_task ON opsn_execution_traces (task_id, seq);
CREATE INDEX idx_traces_tenant_time ON opsn_execution_traces (tenant_id, started_at DESC);

COMMENT ON TABLE opsn_execution_traces IS '每一步工具调用 / LLM 推理的完整记录';
