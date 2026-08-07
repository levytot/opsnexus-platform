-- Migration: 002_create_opsn_users.sql

CREATE TABLE opsn_users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            NOT NULL REFERENCES opsn_tenants(id),
    email           VARCHAR(256)    NOT NULL,
    display_name    VARCHAR(128)    NOT NULL,
    role            VARCHAR(32)     NOT NULL DEFAULT 'operator'
                                    CHECK (role IN ('owner','admin','operator','viewer')),
    status          VARCHAR(16)     NOT NULL DEFAULT 'active'
                                    CHECK (status IN ('active','disabled')),
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),

    UNIQUE (tenant_id, email)
);

CREATE INDEX idx_opsn_users_tenant ON opsn_users (tenant_id);
