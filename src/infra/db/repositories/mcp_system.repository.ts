import { DatabasePool } from '../pg-pool';

export interface IMcpSystemRecord {
  id: string;
  tenantId: string | null;
  name: string;
  displayName: string;
  description?: string;
  url: string;
  authType: 'none' | 'bearer' | 'mtls';
  authConfig?: any;
  timeoutMs: number;
  maxRetries: number;
  heartbeatIntervalMs: number;
  status: 'active' | 'inactive' | 'unhealthy';
  lastHeartbeatAt?: Date;
  lastError?: string;
  createdAt: Date;
  updatedAt: Date;
}

export class McpSystemRepository {
  public static async create(data: Omit<IMcpSystemRecord, 'id' | 'createdAt' | 'updatedAt' | 'lastHeartbeatAt' | 'lastError' | 'status' | 'timeoutMs' | 'maxRetries' | 'heartbeatIntervalMs'> & Partial<Pick<IMcpSystemRecord, 'status' | 'timeoutMs' | 'maxRetries' | 'heartbeatIntervalMs'>>): Promise<IMcpSystemRecord> {
    const query = `
      INSERT INTO opsn_mcp_systems (
        tenant_id, name, display_name, description, url, auth_type, auth_config,
        timeout_ms, max_retries, heartbeat_interval_ms, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING 
        id, tenant_id AS "tenantId", name, display_name AS "displayName", description, 
        url, auth_type AS "authType", auth_config AS "authConfig",
        timeout_ms AS "timeoutMs", max_retries AS "maxRetries", heartbeat_interval_ms AS "heartbeatIntervalMs",
        status, last_heartbeat_at AS "lastHeartbeatAt", last_error AS "lastError",
        created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const values = [
      data.tenantId, data.name, data.displayName, data.description || null, data.url, 
      data.authType || 'none', data.authConfig ? JSON.stringify(data.authConfig) : null,
      data.timeoutMs ?? 30000, data.maxRetries ?? 3, data.heartbeatIntervalMs ?? 60000,
      data.status || 'active'
    ];
    
    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async findById(id: string): Promise<IMcpSystemRecord | null> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", name, display_name AS "displayName", description, 
        url, auth_type AS "authType", auth_config AS "authConfig",
        timeout_ms AS "timeoutMs", max_retries AS "maxRetries", heartbeat_interval_ms AS "heartbeatIntervalMs",
        status, last_heartbeat_at AS "lastHeartbeatAt", last_error AS "lastError",
        created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_mcp_systems
      WHERE id = $1
    `;
    const res = await DatabasePool.query(query, [id]);
    return res.rows[0] || null;
  }

  public static async findAll(tenantId?: string): Promise<IMcpSystemRecord[]> {
    let query = `
      SELECT
        id, tenant_id AS "tenantId", name, display_name AS "displayName", description,
        url, auth_type AS "authType", auth_config AS "authConfig",
        timeout_ms AS "timeoutMs", max_retries AS "maxRetries", heartbeat_interval_ms AS "heartbeatIntervalMs",
        status, last_heartbeat_at AS "lastHeartbeatAt", last_error AS "lastError",
        created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_mcp_systems
    `;
    const values: any[] = [];
    if (tenantId) {
      query += ` WHERE tenant_id = $1 OR tenant_id IS NULL`;
      values.push(tenantId);
    }
    query += ` ORDER BY created_at DESC`;
    const res = await DatabasePool.query(query, values);
    return res.rows;
  }

  public static async update(id: string, updates: Partial<IMcpSystemRecord>): Promise<IMcpSystemRecord | null> {
    const fields: string[] = [];
    const values: any[] = [id];
    let idx = 2;

    if (updates.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(updates.name);
    }
    if (updates.displayName !== undefined) {
      fields.push(`display_name = $${idx++}`);
      values.push(updates.displayName);
    }
    if (updates.description !== undefined) {
      fields.push(`description = $${idx++}`);
      values.push(updates.description);
    }
    if (updates.url !== undefined) {
      fields.push(`url = $${idx++}`);
      values.push(updates.url);
    }

    if (fields.length === 0) return this.findById(id);

    const query = `
      UPDATE opsn_mcp_systems
      SET ${fields.join(', ')}
      WHERE id = $1
      RETURNING *
    `;

    const res = await DatabasePool.query(query, values);
    return res.rows[0] || null;
  }
}
