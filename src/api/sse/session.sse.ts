import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { logger } from '../../infra/logger/pino.logger';

export async function sseRoutes(fastify: FastifyInstance) {
  // SSE Endpoint for streaming session events
  fastify.get('/:sessionId', async (req: FastifyRequest<{ Params: { sessionId: string } }>, reply: FastifyReply) => {
    const { sessionId } = req.params;

    const raw = reply.raw;
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });

    logger.info({ sessionId }, 'New SSE connection established');

    // Send initial connected event
    raw.write(`data: ${JSON.stringify({ type: 'connected', sessionId })}\n\n`);

    // TODO: Subscribe to session events from Redis/Message Broker
    const interval = setInterval(() => {
      raw.write(`data: ${JSON.stringify({ type: 'ping', timestamp: Date.now() })}\n\n`);
    }, 30000); // 30s heartbeat

    req.raw.on('close', () => {
      logger.info({ sessionId }, 'SSE connection closed by client');
      clearInterval(interval);
      // TODO: Cleanup subscriptions
    });
  });
}
