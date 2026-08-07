-- Migration: 003_create_opsn_api_keys.sql

CREATE TABLE opsn_api_keys (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id),
    user_id         UUID            NOT NULL REFERENCES opsn_users(id),
    name            VARCHAR(128)    NOT NULL,                 -- 密钥用途描述
    key_hash        VARCHAR(128)    NOT NULL UNIQUE,          -- SHA-256 哈希，不存明文
    key_prefix      VARCHAR(12)     NOT NULL,                 -- 前 8 位明文，用于列表展示
    scopes          TEXT[]          NOT NULL DEFAULT '{}',    -- 权限范围
    expires_at      TIMESTAMPTZ,                              -- NULL = 永不过期
    last_used_at    TIMESTAMPTZ,
    revoked_at      TIMESTAMPTZ,                              -- 软删除
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now()
);

CREATE INDEX idx_opsn_api_keys_tenant ON opsn_api_keys (tenant_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_opsn_api_keys_hash   ON opsn_api_keys (key_hash)   WHERE revoked_at IS NULL;
