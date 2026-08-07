import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { AgentProfileRepository } from '../../infra/db/repositories/agent_profile.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';

export async function agentProfileRoutes(fastify: FastifyInstance) {
  
  fastify.get('/', async (req: FastifyRequest<{ Querystring: { tenantId: string } }>, reply: FastifyReply) => {
    const tenantId = req.query.tenantId || 'default';
    const profiles = await AgentProfileRepository.list(tenantId);
    return { profiles };
  });

  fastify.post('/', async (req: FastifyRequest<{ Body: { tenantId: string, name: string, description?: string, systemPrompt: string, allowedMcpSystems?: string[] } }>, reply: FastifyReply) => {
    const { tenantId, name, description, systemPrompt, allowedMcpSystems } = req.body;
    
    if (!name || !systemPrompt) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'name and systemPrompt are required');
    }

    const profile = await AgentProfileRepository.create({
      tenantId: tenantId || 'default',
      name,
      description,
      systemPrompt,
      allowedMcpSystems,
      status: 'active'
    });

    return reply.code(201).send(profile);
  });
  fastify.put('/:id', async (req: FastifyRequest<{ Params: { id: string }, Body: { tenantId: string, name?: string, description?: string, systemPrompt?: string, allowedMcpSystems?: string[] } }>, reply: FastifyReply) => {
    const { id } = req.params;
    const { tenantId, name, description, systemPrompt, allowedMcpSystems } = req.body;
    
    const profile = await AgentProfileRepository.update(id, tenantId || 'default', {
      name,
      description,
      systemPrompt,
      allowedMcpSystems
    });

    if (!profile) {
      return reply.code(404).send({ error: 'Agent Profile not found' });
    }

    return reply.send(profile);
  });

  fastify.delete('/:id', async (req: FastifyRequest<{ Params: { id: string }, Querystring: { tenantId: string } }>, reply: FastifyReply) => {
    const { id } = req.params;
    const tenantId = req.query.tenantId || 'default';
    
    await AgentProfileRepository.delete(id, tenantId);
    return reply.status(204).send();
  });
}
