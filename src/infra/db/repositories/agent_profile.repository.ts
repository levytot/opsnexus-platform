import { DatabasePool } from '../pg-pool';

export interface IAgentProfileRecord {
  id: string;
  tenantId: string;
  name: string;
  description?: string;
  systemPrompt: string;
  allowedMcpSystems?: string[];
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export class AgentProfileRepository {
  public static async create(data: Omit<IAgentProfileRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<IAgentProfileRecord> {
    const query = `
      INSERT INTO opsn_agent_profiles (tenant_id, name, description, system_prompt, allowed_mcp_systems, status)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING 
        id, tenant_id AS "tenantId", name, description, system_prompt AS "systemPrompt", 
        allowed_mcp_systems AS "allowedMcpSystems", status, created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const values = [
      data.tenantId, data.name, data.description || null, data.systemPrompt, 
      data.allowedMcpSystems ? JSON.stringify(data.allowedMcpSystems) : null, data.status || 'active'
    ];
    
    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async update(id: string, tenantId: string, data: Partial<IAgentProfileRecord>): Promise<IAgentProfileRecord | null> {
    const updates: string[] = [];
    const values: any[] = [id, tenantId];
    let paramIndex = 3;

    if (data.name !== undefined) {
      updates.push(`name = $${paramIndex++}`);
      values.push(data.name);
    }
    if (data.description !== undefined) {
      updates.push(`description = $${paramIndex++}`);
      values.push(data.description);
    }
    if (data.systemPrompt !== undefined) {
      updates.push(`system_prompt = $${paramIndex++}`);
      values.push(data.systemPrompt);
    }
    if (data.allowedMcpSystems !== undefined) {
      updates.push(`allowed_mcp_systems = $${paramIndex++}`);
      values.push(data.allowedMcpSystems ? JSON.stringify(data.allowedMcpSystems) : null);
    }

    if (updates.length === 0) return this.findById(id, tenantId);

    const query = `
      UPDATE opsn_agent_profiles
      SET ${updates.join(', ')}, updated_at = NOW()
      WHERE id = $1 AND tenant_id = $2
      RETURNING
        id, tenant_id AS "tenantId", name, description, system_prompt AS "systemPrompt",
        allowed_mcp_systems AS "allowedMcpSystems", status, created_at AS "createdAt", updated_at AS "updatedAt"
    `;

    const res = await DatabasePool.query(query, values);
    return res.rows[0] || null;
  }

  public static async delete(id: string, tenantId: string): Promise<void> {
    const query = `DELETE FROM opsn_agent_profiles WHERE id = $1 AND tenant_id = $2`;
    await DatabasePool.query(query, [id, tenantId]);
  }

  public static async findById(id: string, tenantId: string): Promise<IAgentProfileRecord | null> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", name, description, system_prompt AS "systemPrompt", 
        allowed_mcp_systems AS "allowedMcpSystems", status, created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_agent_profiles
      WHERE id = $1 AND tenant_id = $2
    `;
    const res = await DatabasePool.query(query, [id, tenantId]);
    return res.rows[0] || null;
  }

  public static async list(tenantId: string): Promise<IAgentProfileRecord[]> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", name, description, system_prompt AS "systemPrompt", 
        allowed_mcp_systems AS "allowedMcpSystems", status, created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_agent_profiles
      WHERE tenant_id = $1 AND status = 'active'
      ORDER BY created_at DESC
    `;
    const res = await DatabasePool.query(query, [tenantId]);
    return res.rows;
  }
}
