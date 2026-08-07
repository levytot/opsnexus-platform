import { DatabasePool } from '../pg-pool';

export interface ITenant {
  id: string;
  name: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export class TenantRepository {
  public static async create(name: string): Promise<ITenant> {
    const query = `
      INSERT INTO opsn_tenants (name, status)
      VALUES ($1, 'ACTIVE')
      RETURNING id, name, status, created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const res = await DatabasePool.query(query, [name]);
    return res.rows[0];
  }

  public static async findById(id: string): Promise<ITenant | null> {
    const query = `
      SELECT id, name, status, created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_tenants
      WHERE id = $1
    `;
    const res = await DatabasePool.query(query, [id]);
    return res.rows[0] || null;
  }

  public static async updateStatus(id: string, status: string): Promise<ITenant | null> {
    const query = `
      UPDATE opsn_tenants
      SET status = $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING id, name, status, created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const res = await DatabasePool.query(query, [id, status]);
    return res.rows[0] || null;
  }

  public static async findDefault(): Promise<any | null> {
    const query = `
      SELECT id, name, slug, status, plan, settings
      FROM opsn_tenants
      WHERE slug = 'demo-tenant'
      LIMIT 1
    `;
    const res = await DatabasePool.query(query, []);
    return res.rows[0] || null;
  }
}
