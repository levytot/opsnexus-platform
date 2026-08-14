import fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import { logger } from './infra/logger/pino.logger';
import { errorHandler } from './api/middleware/error-handler.middleware';

import { taskRoutes } from './api/routes/task.routes';
import { taskRunRoutes } from './api/routes/task_run.routes';
import { sseRoutes } from './api/sse/session.sse';
import { mcpSystemRoutes } from './api/routes/mcp-systems.routes';
import { approvalRoutes } from './api/routes/approval.routes';
import { sopRoutes } from './api/routes/sop.routes';
import { tenantRoutes } from './api/routes/tenant.routes';
import { agentRoutes } from './api/routes/agent.routes';
import { chatRoutes } from './api/routes/chat.routes';
import { taskEventRoutes } from './api/routes/task_event.routes';

export async function buildApp(): Promise<FastifyInstance> {
  const app = fastify({
    logger: true, // Use default fastify logger to avoid typings conflict for now
    disableRequestLogging: true,
  });

  await app.register(cors);
  await app.register(sensible);
  
  app.setErrorHandler(errorHandler);

  // Health checks
  app.get('/health/live', async () => {
    return { status: 'ok' };
  });

  app.get('/health/ready', async () => {
    return { status: 'ready' };
  });

  // API Routes
  app.register(async (api) => {
    await app.register(taskRoutes, { prefix: '/tasks' });
    await app.register(taskRunRoutes, { prefix: '/task-runs' });
    await app.register(taskEventRoutes, { prefix: '/tasks' });
    await app.register(sseRoutes, { prefix: '/session' });
    await app.register(mcpSystemRoutes, { prefix: '/mcp-systems' });
    await app.register(approvalRoutes, { prefix: '/approvals' });
    await app.register(sopRoutes, { prefix: '/sops' });
    await app.register(tenantRoutes, { prefix: '/tenants' });
    await app.register(agentRoutes, { prefix: '/agents' });
    await app.register(chatRoutes, { prefix: '/chats' });
  }, { prefix: '/api/v1' });

  return app;
}
