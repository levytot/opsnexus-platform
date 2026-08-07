import { DatabasePool } from '../pg-pool';

export interface ISopTemplateRecord {
  id: string;
  tenant_id: string | null;
  template_id: string;
  name: string;
  description: string | null;
  version: string;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  trigger_patterns: string[];
  inputs_schema: Record<string, unknown>;
  steps: Record<string, unknown>[];
  guard_overrides: Record<string, unknown>;
  status: 'active' | 'disabled' | 'deprecated';
  usage_count: number;
  created_at: Date;
  updated_at: Date;
}

export class SopRepository {
  public static async findAllActive(): Promise<ISopTemplateRecord[]> {
    const res = await DatabasePool.query(
      `SELECT * FROM opsn_sop_templates WHERE status = 'active' ORDER BY created_at DESC`
    );
    return res.rows;
  }

  public static async findById(id: string): Promise<ISopTemplateRecord | null> {
    const res = await DatabasePool.query(
      `SELECT * FROM opsn_sop_templates WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  }

  public static async create(data: Omit<ISopTemplateRecord, 'id' | 'usage_count' | 'created_at' | 'updated_at'>): Promise<ISopTemplateRecord> {
    const query = `
      INSERT INTO opsn_sop_templates (
        tenant_id, template_id, name, description, version, risk_level,
        trigger_patterns, inputs_schema, steps, guard_overrides, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11)
      RETURNING *
    `;
    const values = [
      data.tenant_id, data.template_id, data.name, data.description,
      data.version, data.risk_level, data.trigger_patterns,
      JSON.stringify(data.inputs_schema || {}), JSON.stringify(data.steps || []), JSON.stringify(data.guard_overrides || {}), data.status
    ];
    const res = await DatabasePool.query(query, values);
    return res.rows[0];
  }

  public static async update(id: string, data: Partial<Omit<ISopTemplateRecord, 'id' | 'created_at' | 'updated_at'>>): Promise<ISopTemplateRecord | null> {
    const updates: string[] = [];
    const values: any[] = [];
    let i = 1;

    for (const [key, value] of Object.entries(data)) {
      // Postgres relies on camelCase in JS typically mapping to snake_case in DB unless explicitly quoted
      // But we need to ensure we don't accidentally update `id`, `created_at`, or any undefined columns
      // The frontend sends `tenantId`, `tenant_id`, etc.
      // So we map frontend payload keys to DB columns explicitly if needed, or filter out invalid ones
      const dbCol = key.replace(/([A-Z])/g, "_$1").toLowerCase();
      
      // Skip fields that shouldn't be updated this way
      if (['id', 'created_at', 'updated_at', 'usage_count', 'tenant_id'].includes(dbCol)) {
        continue;
      }
      
      // Handle jsonb fields properly
      if (['inputs_schema', 'steps', 'guard_overrides'].includes(dbCol) && typeof value === 'object') {
         updates.push(`${dbCol} = $${i}::jsonb`);
         values.push(JSON.stringify(value));
         i++;
      } else {
         updates.push(`${dbCol} = $${i}`);
         values.push(value);
         i++;
      }
    }

    if (updates.length === 0) return this.findById(id);

    updates.push(`updated_at = NOW()`);
    values.push(id);

    const query = `
      UPDATE opsn_sop_templates 
      SET ${updates.join(', ')} 
      WHERE id = $${i} 
      RETURNING *
    `;
    const res = await DatabasePool.query(query, values);
    return res.rows[0] || null;
  }

  public static async delete(id: string): Promise<boolean> {
    const res = await DatabasePool.query(
      `DELETE FROM opsn_sop_templates WHERE id = $1`,
      [id]
    );
    return (res.rowCount ?? 0) > 0;
  }
}
