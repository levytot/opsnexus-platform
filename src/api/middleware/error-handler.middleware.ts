import { FastifyError, FastifyRequest, FastifyReply } from 'fastify';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';
import { logger } from '../../infra/logger/pino.logger';

export function errorHandler(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  logger.error({ err: error, url: request.url }, 'Request failed');

  if (error instanceof DomainException) {
    const status = mapErrorCodeToStatus(error.code);
    return reply.status(status).send({
      code: error.code,
      message: error.message,
      details: error.details
    });
  }

  // Handle Fastify Validation Errors (Zod)
  if (error.validation) {
    return reply.status(400).send({
      code: ErrorCode.VALIDATION_ERROR,
      message: 'Validation failed',
      details: error.validation
    });
  }

  return reply.status(500).send({
    code: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected error occurred'
  });
}

function mapErrorCodeToStatus(code: ErrorCode): number {
  if (code.startsWith('00')) return 400; // Assuming 00001, 00002 are bad request/rate limit
  if (code.startsWith('A0')) return 500;
  if (code.startsWith('V0')) return 422;
  if (code.startsWith('M0')) return 502;
  if (code.startsWith('S0')) return 403;
  if (code.startsWith('F0')) return 500;
  return 500;
}
