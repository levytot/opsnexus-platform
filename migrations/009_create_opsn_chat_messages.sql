-- Migration: 009_create_opsn_chat_messages.sql

CREATE TABLE opsn_chat_messages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chat_id         UUID    NOT NULL REFERENCES opsn_chats(id) ON DELETE CASCADE,
    tenant_id       UUID    NOT NULL REFERENCES opsn_tenants(id),

    -- ── 排序 ──
    seq             INT     NOT NULL,

    -- ── 消息内容 ──
    role            VARCHAR(16) NOT NULL
                    CHECK (role IN ('user','assistant','system')),
    content         TEXT        NOT NULL,
    content_type    VARCHAR(16) NOT NULL DEFAULT 'text'
                    CHECK (content_type IN ('text','markdown','tool_result')),

    -- ── 关联 ──
    task_run_id     UUID, -- Point to opsn_task_runs (FK added in 010)

    parent_message_id UUID,

    -- ── 元数据 ──
    metadata        JSONB NOT NULL DEFAULT '{}',

    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_chat_messages_seq ON opsn_chat_messages (chat_id, seq);
CREATE INDEX idx_chat_messages_task_run ON opsn_chat_messages (task_run_id) WHERE task_run_id IS NOT NULL;

COMMENT ON TABLE opsn_chat_messages IS '聊天消息记录，支持关联 Task Run';
