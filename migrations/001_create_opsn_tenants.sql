-- Migration: 001_create_opsn_tenants.sql

CREATE TABLE opsn_tenants (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(128)    NOT NULL,
    slug            VARCHAR(64)     NOT NULL UNIQUE,          -- URL 友好标识
    status          VARCHAR(16)     NOT NULL DEFAULT 'active'
                                    CHECK (status IN ('active','suspended','deleted')),
    plan            VARCHAR(32)     NOT NULL DEFAULT 'standard',
    settings        JSONB           NOT NULL DEFAULT '{}',    -- 租户级全局设置
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now()
);

COMMENT ON TABLE opsn_tenants IS '租户主数据，所有业务表的隔离根';
