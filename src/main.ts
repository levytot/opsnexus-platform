import 'dotenv/config';
import crypto from 'crypto';
if (!globalThis.crypto) {
  // @ts-ignore
  globalThis.crypto = crypto;
}
import { loadEnv } from './infra/config/loader';
import { buildApp } from './app';
import { logger } from './infra/logger/pino.logger';

async function bootstrap() {
  try {
    const env = loadEnv();
    const app = await buildApp();
    const port = env.PORT;
    
    await app.listen({ port, host: '127.0.0.1' });
    logger.info(`🚀 OpsNexus Platform started on port ${port}`);

    // Graceful Shutdown
    const signals = ['SIGINT', 'SIGTERM'];
    for (const signal of signals) {
      process.on(signal, async () => {
        logger.info(`Received ${signal}, shutting down gracefully...`);
        await app.close();
        process.exit(0);
      });
    }

  } catch (err) {
    logger.error({ err }, 'Failed to bootstrap application');
    process.exit(1);
  }
}

bootstrap();
