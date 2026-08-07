import { z } from 'zod';
import { logger } from '../logger/pino.logger';

export const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  OPENAI_API_KEY: z.string().min(1, 'OPENAI_API_KEY is required'),
  OPENAI_MODEL: z.string().default('gpt-4-turbo'),
  OPENAI_BASE_URL: z.string().optional(), // Corporate relay proxy
  HTTP_PROXY: z.string().optional(), // Corporate network proxy
  DATABASE_URL: z.string().default('postgres://postgres:postgres@localhost:5432/opsnexus'),
  DB_POOL_MAX_SIZE: z.coerce.number().optional().default(20),
  DB_POOL_IDLE_TIMEOUT: z.coerce.number().optional().default(30000),
  DB_POOL_CONNECTION_TIMEOUT: z.coerce.number().optional().default(2000)
});

export type EnvConfig = z.infer<typeof envSchema>;

let cachedEnv: EnvConfig | null = null;

export function loadEnv(): EnvConfig {
  if (cachedEnv) return cachedEnv;

  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    logger.fatal({ errors: parsed.error.format() }, 'Environment validation failed');
    process.exit(1);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}
