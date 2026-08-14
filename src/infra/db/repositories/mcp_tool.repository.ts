import { DatabasePool } from '../pg-pool';

export interface IMcpToolRecord {
  id: string;
  systemId: string;
  tenantId: string | null;
  name: string;
  description?: string;
  inputSchema: any;
  outputSchema?: any;
  isDestructive: boolean;
  requiresApproval: boolean;
  category?: string;
  discoveredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export class McpToolRepository {
  public static async upsert(data: Omit<IMcpToolRecord, 'id' | 'createdAt' | 'updatedAt' | 'discoveredAt'>): Promise<IMcpToolRecord> {
    const query = `
      INSERT INTO opsn_mcp_tools (
        system_id, tenant_id, name, description, input_schema, output_schema,
        is_destructive, requires_approval, category
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (system_id, name) DO UPDATE SET
        description = EXCLUDED.description,
        input_schema = EXCLUDED.input_schema,
        output_schema = EXCLUDED.output_schema,
        is_destructive = EXCLUDED.is_destructive,
        requires_approval = EXCLUDED.requires_approval,
        category = EXCLUDED.category,
        discovered_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      RETURNING 
        id, system_id AS "systemId", tenant_id AS "tenantId", name, description, 
        input_schema AS "inputSchema", output_schema AS "outputSchema",
        is_destructive AS "isDestructive", requires_approval AS "requiresApproval", category,
        discovered_at AS "discoveredAt", created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const values = [
      data.systemId, data.tenantId, data.name, data.description || null,
      typeof data.inputSchema === 'string' ? data.inputSchema : JSON.stringify(data.inputSchema || {}),
      data.outputSchema ? (typeof data.outputSchema === 'string' ? data.outputSchema : JSON.stringify(data.outputSchema)) : null,
      data.isDestructive || false, data.requiresApproval || false, data.category || null
    ];
    
    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async findActiveTools(): Promise<any[]> {
    const query = `
      SELECT t.name as "name", t.description, t.input_schema as "inputSchema", s.name as "system", t.requires_approval as "requiresApproval"
      FROM opsn_mcp_tools t
      JOIN opsn_mcp_systems s ON t.system_id = s.id
      WHERE s.status = 'active'
    `;
    const res = await DatabasePool.query(query);
    return res.rows;
  }

  public static async findActiveToolsBySystems(systemIds: string[]): Promise<any[]> {
    if (!systemIds || systemIds.length === 0) return [];
    
    // Create parameterized placeholders like $1, $2, $3
    const placeholders = systemIds.map((_, i) => `$${i + 1}`).join(', ');
    
    const query = `
      SELECT t.name as "name", t.description, t.input_schema as "inputSchema", s.name as "system", t.requires_approval as "requiresApproval"
      FROM opsn_mcp_tools t
      JOIN opsn_mcp_systems s ON t.system_id = s.id
      WHERE s.status = 'active' AND s.id IN (${placeholders})
    `;
    const res = await DatabasePool.query(query, systemIds);
    return res.rows;
  }

  public static async findBySystemId(systemId: string): Promise<IMcpToolRecord[]> {
    const query = `
      SELECT
        id, system_id AS "systemId", tenant_id AS "tenantId", name, description,
        input_schema AS "inputSchema", output_schema AS "outputSchema",
        is_destructive AS "isDestructive", requires_approval AS "requiresApproval", category,
        discovered_at AS "discoveredAt", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_mcp_tools
      WHERE system_id = $1
      ORDER BY name ASC
    `;
    const res = await DatabasePool.query(query, [systemId]);
    return res.rows;
  }

  public static async update(id: string, updates: Partial<IMcpToolRecord>): Promise<IMcpToolRecord | null> {
    const fields: string[] = [];
    const values: any[] = [id];
    let idx = 2;

    if (updates.description !== undefined) {
      fields.push(`description = $${idx++}`);
      values.push(updates.description);
    }
    if (updates.isDestructive !== undefined) {
      fields.push(`is_destructive = $${idx++}`);
      values.push(updates.isDestructive);
    }
    if (updates.requiresApproval !== undefined) {
      fields.push(`requires_approval = $${idx++}`);
      values.push(updates.requiresApproval);
    }
    if (updates.category !== undefined) {
      fields.push(`category = $${idx++}`);
      values.push(updates.category);
    }

    if (updates.inputSchema !== undefined) {
      fields.push(`input_schema = $${idx++}`);
      values.push(updates.inputSchema);
    }
    if (updates.outputSchema !== undefined) {
      fields.push(`output_schema = $${idx++}`);
      values.push(updates.outputSchema);
    }


    if (fields.length === 0) {
      const res = await DatabasePool.query('SELECT * FROM opsn_mcp_tools WHERE id = $1', [id]);
      return res.rows[0] || null;
    }

    const query = `
      UPDATE opsn_mcp_tools
      SET ${fields.join(', ')}
      WHERE id = $1
      RETURNING
        id, system_id AS "systemId", tenant_id AS "tenantId", name, description,
        input_schema AS "inputSchema", output_schema AS "outputSchema",
        is_destructive AS "isDestructive", requires_approval AS "requiresApproval", category,
        discovered_at AS "discoveredAt", created_at AS "createdAt", updated_at AS "updatedAt"
    `;

    const res = await DatabasePool.query(query, values);
    return res.rows[0] || null;
  }
}
