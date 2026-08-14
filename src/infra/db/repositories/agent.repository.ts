import { DatabasePool } from '../pg-pool';

export interface IAgentRecord {
  id: string;
  tenantId: string;
  name: string;
  slug?: string;
  description?: string;
  avatarUrl?: string;
  systemPrompt: string;
  personality?: any;
  allowedMcpSystems?: string[];
  maxToolCalls: number;
  maxIterations: number;
  modelProvider?: string;
  modelName?: string;
  modelConfig?: any;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export class AgentRepository {
  public static async create(data: Partial<IAgentRecord> & { tenantId: string; name: string; systemPrompt: string }): Promise<IAgentRecord> {
    const query = `
      INSERT INTO opsn_agents (
        tenant_id, name, slug, description, avatar_url, system_prompt, 
        personality, allowed_mcp_systems, max_tool_calls, max_iterations, 
        model_provider, model_name, model_config, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      RETURNING 
        id, tenant_id AS "tenantId", name, slug, description, avatar_url AS "avatarUrl", 
        system_prompt AS "systemPrompt", personality, allowed_mcp_systems AS "allowedMcpSystems", 
        max_tool_calls AS "maxToolCalls", max_iterations AS "maxIterations", 
        model_provider AS "modelProvider", model_name AS "modelName", 
        model_config AS "modelConfig", status, created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const values = [
      data.tenantId,
      data.name,
      data.slug || null,
      data.description || null,
      data.avatarUrl || null,
      data.systemPrompt,
      data.personality ? JSON.stringify(data.personality) : '{}',
      data.allowedMcpSystems ? JSON.stringify(data.allowedMcpSystems) : null,
      data.maxToolCalls || 20,
      data.maxIterations || 10,
      data.modelProvider || null,
      data.modelName || null,
      data.modelConfig ? JSON.stringify(data.modelConfig) : '{}',
      data.status || 'active'
    ];
    
    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async update(id: string, tenantId: string, data: Partial<IAgentRecord>): Promise<IAgentRecord | null> {
    const updates: string[] = [];
    const values: any[] = [id, tenantId];
    let paramIndex = 3;

    const fieldsMapping: Record<string, string> = {
      name: 'name',
      slug: 'slug',
      description: 'description',
      avatarUrl: 'avatar_url',
      systemPrompt: 'system_prompt',
      personality: 'personality',
      allowedMcpSystems: 'allowed_mcp_systems',
      maxToolCalls: 'max_tool_calls',
      maxIterations: 'max_iterations',
      modelProvider: 'model_provider',
      modelName: 'model_name',
      modelConfig: 'model_config',
      status: 'status'
    };

    for (const [key, columnName] of Object.entries(fieldsMapping)) {
      if (data[key as keyof IAgentRecord] !== undefined) {
        updates.push(`${columnName} = $${paramIndex++}`);
        const val = data[key as keyof IAgentRecord];
        if (key === 'personality' || key === 'modelConfig') {
          values.push(JSON.stringify(val));
        } else if (key === 'allowedMcpSystems') {
          values.push(val ? JSON.stringify(val) : null);
        } else {
          values.push(val);
        }
      }
    }

    if (updates.length === 0) return this.findById(id, tenantId);

    const query = `
      UPDATE opsn_agents
      SET ${updates.join(', ')}, updated_at = NOW()
      WHERE id = $1 AND tenant_id = $2
      RETURNING
        id, tenant_id AS "tenantId", name, slug, description, avatar_url AS "avatarUrl", 
        system_prompt AS "systemPrompt", personality, allowed_mcp_systems AS "allowedMcpSystems", 
        max_tool_calls AS "maxToolCalls", max_iterations AS "maxIterations", 
        model_provider AS "modelProvider", model_name AS "modelName", 
        model_config AS "modelConfig", status, created_at AS "createdAt", updated_at AS "updatedAt"
    `;

    const res = await DatabasePool.query(query, values);
    return res.rows[0] || null;
  }

  public static async delete(id: string, tenantId: string): Promise<void> {
    const query = `DELETE FROM opsn_agents WHERE id = $1 AND tenant_id = $2`;
    await DatabasePool.query(query, [id, tenantId]);
  }

  public static async findById(id: string, tenantId: string): Promise<IAgentRecord | null> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", name, slug, description, avatar_url AS "avatarUrl", 
        system_prompt AS "systemPrompt", personality, allowed_mcp_systems AS "allowedMcpSystems", 
        max_tool_calls AS "maxToolCalls", max_iterations AS "maxIterations", 
        model_provider AS "modelProvider", model_name AS "modelName", 
        model_config AS "modelConfig", status, created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_agents
      WHERE id = $1 AND tenant_id = $2
    `;
    const res = await DatabasePool.query(query, [id, tenantId]);
    return res.rows[0] || null;
  }

  public static async list(tenantId: string): Promise<IAgentRecord[]> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", name, slug, description, avatar_url AS "avatarUrl", 
        system_prompt AS "systemPrompt", personality, allowed_mcp_systems AS "allowedMcpSystems", 
        max_tool_calls AS "maxToolCalls", max_iterations AS "maxIterations", 
        model_provider AS "modelProvider", model_name AS "modelName", 
        model_config AS "modelConfig", status, created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_agents
      WHERE tenant_id = $1 AND status = 'active'
      ORDER BY created_at DESC
    `;
    const res = await DatabasePool.query(query, [tenantId]);
    return res.rows;
  }
}
