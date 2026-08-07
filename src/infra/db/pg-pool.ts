import { Pool, PoolConfig } from 'pg';
import { loadEnv } from '../config/loader';
import { logger } from '../logger/pino.logger';

export class DatabasePool {
  private static instance: Pool | null = null;

  public static getInstance(): Pool {
    if (this.instance) {
      return this.instance;
    }

    const env = loadEnv();
    
    const config: PoolConfig = {
      connectionString: env.DATABASE_URL,
      max: env.DB_POOL_MAX_SIZE || 20,
      idleTimeoutMillis: env.DB_POOL_IDLE_TIMEOUT || 30000,
      connectionTimeoutMillis: env.DB_POOL_CONNECTION_TIMEOUT || 2000,
    };

    this.instance = new Pool(config);

    this.instance.on('connect', () => {
      logger.debug('New database connection established');
    });

    this.instance.on('error', (err) => {
      logger.error({ err }, 'Unexpected error on idle database client');
      process.exit(-1);
    });

    logger.info('Database pool initialized');
    return this.instance;
  }

  public static async query(text: string, params?: any[]) {
    const start = Date.now();
    const pool = this.getInstance();
    
    try {
      const res = await pool.query(text, params);
      const duration = Date.now() - start;
      logger.debug({ query: text, params, duration, rows: res.rowCount }, 'Executed database query');
      return res;
    } catch (error) {
      const duration = Date.now() - start;
      logger.error({ query: text, params, duration, error }, 'Database query failed');
      throw error;
    }
  }

  public static async transaction<T>(callback: (client: any) => Promise<T>): Promise<T> {
    const pool = this.getInstance();
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  public static async shutdown(): Promise<void> {
    if (this.instance) {
      await this.instance.end();
      this.instance = null;
      logger.info('Database pool shut down');
    }
  }
}
