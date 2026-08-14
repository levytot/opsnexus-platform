-- Migration: 008_create_opsn_chats.sql

CREATE TABLE opsn_chats (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID    NOT NULL REFERENCES opsn_tenants(id),
    user_id         UUID    NOT NULL REFERENCES opsn_users(id),

    -- ── 基本信息 ──
    title           VARCHAR(256),
    agent_id        UUID    REFERENCES opsn_agents(id),

    -- ── 统计 ──
    message_count   INT     NOT NULL DEFAULT 0,
    last_message_at TIMESTAMPTZ,

    -- ── 状态 ──
    status          VARCHAR(16) NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','archived','deleted')),

    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_chats_user ON opsn_chats (tenant_id, user_id, last_message_at DESC);
CREATE INDEX idx_chats_active ON opsn_chats (tenant_id, user_id) WHERE status = 'active';

COMMENT ON TABLE opsn_chats IS 'Chat 会话容器';
