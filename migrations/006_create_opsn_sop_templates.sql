-- Migration: 006_create_opsn_sop_templates.sql

CREATE TABLE opsn_sop_templates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID            REFERENCES opsn_tenants(id),   -- NULL = 全局模板

    template_id     VARCHAR(64)     NOT NULL,                 -- "pod-restart"
    name            VARCHAR(128)    NOT NULL,
    description     TEXT,
    version         VARCHAR(16)     NOT NULL DEFAULT '1.0',
    risk_level      VARCHAR(16)     NOT NULL DEFAULT 'LOW'
                                    CHECK (risk_level IN ('LOW','MEDIUM','HIGH','CRITICAL')),

    -- ── 模板内容 ──
    trigger_patterns TEXT[]         NOT NULL DEFAULT '{}',    -- 正则匹配模式
    inputs_schema   JSONB           NOT NULL DEFAULT '{}',    -- 输入参数 Schema
    steps           JSONB           NOT NULL,                 -- 步骤定义（完整 YAML → JSON）
    guard_overrides JSONB           NOT NULL DEFAULT '{}',    -- 审批覆盖规则

    -- ── 状态 ──
    status          VARCHAR(16)     NOT NULL DEFAULT 'active'
                                    CHECK (status IN ('active','disabled','deprecated')),
    usage_count     INT             NOT NULL DEFAULT 0,       -- 被命中次数（统计用）

    created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),

    UNIQUE (tenant_id, template_id, version)
);

CREATE INDEX idx_opsn_sop_templates_tenant ON opsn_sop_templates (tenant_id, status);
CREATE INDEX idx_opsn_sop_templates_global ON opsn_sop_templates (template_id)
    WHERE tenant_id IS NULL AND status = 'active';
