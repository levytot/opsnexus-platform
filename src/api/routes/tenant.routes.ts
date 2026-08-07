import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { TenantRepository } from '../../infra/db/repositories/tenant.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';

export async function tenantRoutes(fastify: FastifyInstance) {
  fastify.get('/default', async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      // For now, return the default demo tenant we seeded
      const tenant = await TenantRepository.findDefault();
      if (!tenant) {
        throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, 'Default tenant not found');
      }
      return reply.send(tenant);
    } catch (error) {
      req.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch default tenant' });
    }
  });
}
