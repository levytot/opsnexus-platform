-- Migration: 012_create_opsn_execution_traces.sql

CREATE TABLE opsn_execution_traces (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id),
    task_run_id     UUID            REFERENCES opsn_task_runs(id) ON DELETE CASCADE,

    -- ── 定位 ──
    seq             INT             NOT NULL,
    node_name       VARCHAR(64)     NOT NULL,

    -- ── 确定性模式字段 ──
    step_id         VARCHAR(64),
    system_name     VARCHAR(64),
    tool_name       VARCHAR(128),
    tool_args       JSONB,

    -- ── ReAct 模式字段 ──
    iteration       INT,
    thought         TEXT,

    -- ── 结果 ──
    status          VARCHAR(16)     NOT NULL DEFAULT 'running'
                                    CHECK (status IN ('running','success','failed','skipped')),
    result_summary  TEXT,
    error_message   TEXT,
    error_code      VARCHAR(16),

    -- ── 耗时 ──
    duration_ms     INT,
    started_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    completed_at    TIMESTAMPTZ,

    -- ── Chat 关联字段 & LLM Call 外键关联 ──
    chat_id         UUID            REFERENCES opsn_chats(id) ON DELETE CASCADE,
    message_id      UUID            REFERENCES opsn_chat_messages(id) ON DELETE CASCADE,
    llm_call_id     UUID            REFERENCES opsn_llm_call_logs(id) ON DELETE SET NULL,

    -- ── 阶段与模式 ──
    trace_phase     VARCHAR(16)     NOT NULL DEFAULT 'task'
                                    CHECK (trace_phase IN ('chat', 'task')),
    execution_mode  VARCHAR(16)     CHECK (execution_mode IN ('deterministic', 'autonomous')),

    -- ── 执行与工具动态 ──
    trace_type      VARCHAR(32)     NOT NULL DEFAULT 'tool_call'
                                    CHECK (trace_type IN (
                                        'tool_call',             -- MCP 工具执行
                                        'agent_reasoning',       -- Agent 推理思考步骤
                                        'intent_classify',       -- 意图识别/分类流转
                                        'definition_match',      -- 模板/任务定义匹配流转
                                        'response_generate',     -- 最终文本回复渲染生成
                                        'approval_gate',         -- 审批拦截与人工审核状态
                                        'step_transition'        -- SOP 节点步骤跳转与流转轨迹
                                    ))
);

CREATE INDEX idx_traces_task_run ON opsn_execution_traces (task_run_id, seq) WHERE task_run_id IS NOT NULL;
CREATE INDEX idx_traces_chat ON opsn_execution_traces (chat_id, seq) WHERE chat_id IS NOT NULL;
CREATE INDEX idx_traces_message ON opsn_execution_traces (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX idx_traces_llm_call ON opsn_execution_traces (llm_call_id) WHERE llm_call_id IS NOT NULL;
CREATE INDEX idx_traces_phase ON opsn_execution_traces (tenant_id, trace_phase, started_at DESC);

COMMENT ON TABLE opsn_execution_traces IS '统一执行轨迹表：聚焦于动作流转与MCP工具调用，LLM大模型底层交互细节参见外键关联的 opsn_llm_call_logs';
COMMENT ON COLUMN opsn_execution_traces.seq IS '步骤序号（chat 内或 task 内递增，由应用层维护其连续性）';
