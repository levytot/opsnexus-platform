-- Migration: 016_seed_global_data.sql
-- Add global MCP systems or default SOPs here
INSERT INTO opsn_tenants (id, name, slug, status, plan, settings)
VALUES ('123e4567-e89b-12d3-a456-426614174000', 'Demo Tenant', 'demo-tenant', 'active', 'standard', '{}')
ON CONFLICT (id) DO NOTHING;

-- Seed Demo MCP System
INSERT INTO opsn_mcp_systems (id, name, display_name, description, url, status)
VALUES ('a1b2c3d4-e5f6-4a5b-8c9d-0123456789ab', 'demo-mcp', 'Demo Assistant MCP', 'Provides basic weather and daily chat tools', 'http://localhost:3001/sse', 'active')
ON CONFLICT (id) DO NOTHING;