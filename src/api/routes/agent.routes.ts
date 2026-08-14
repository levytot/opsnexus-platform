import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { AgentRepository } from '../../infra/db/repositories/agent.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';

export async function agentRoutes(fastify: FastifyInstance) {
  
  fastify.get('/', async (req: FastifyRequest<{ Querystring: { tenantId?: string } }>, reply: FastifyReply) => {
    const tenantId = req.query.tenantId || 'default';
    const agents = await AgentRepository.list(tenantId);
    return { agents };
  });

  fastify.post('/', async (req: FastifyRequest<{ Body: { tenantId?: string, name: string, description?: string, systemPrompt: string, allowedMcpSystems?: string[], slug?: string, maxToolCalls?: number, maxIterations?: number, modelProvider?: string, modelName?: string, modelConfig?: any } }>, reply: FastifyReply) => {
    const { tenantId, name, description, systemPrompt, allowedMcpSystems, slug, maxToolCalls, maxIterations, modelProvider, modelName, modelConfig } = req.body;
    
    if (!name || !systemPrompt) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'name and systemPrompt are required');
    }

    const agent = await AgentRepository.create({
      tenantId: tenantId || 'default',
      name,
      description,
      systemPrompt,
      allowedMcpSystems,
      slug,
      maxToolCalls,
      maxIterations,
      modelProvider,
      modelName,
      modelConfig
    });

    return reply.status(201).send(agent);
  });

  fastify.put('/:id', async (req: FastifyRequest<{ Params: { id: string }, Body: { tenantId?: string, name?: string, description?: string, systemPrompt?: string, allowedMcpSystems?: string[], slug?: string, maxToolCalls?: number, maxIterations?: number, modelProvider?: string, modelName?: string, modelConfig?: any } }>, reply: FastifyReply) => {
    const { id } = req.params;
    const { tenantId, name, description, systemPrompt, allowedMcpSystems, slug, maxToolCalls, maxIterations, modelProvider, modelName, modelConfig } = req.body;

    const agent = await AgentRepository.update(id, tenantId || 'default', {
      name,
      description,
      systemPrompt,
      allowedMcpSystems,
      slug,
      maxToolCalls,
      maxIterations,
      modelProvider,
      modelName,
      modelConfig
    });

    if (!agent) {
      throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, `Agent ${id} not found`);
    }

    return agent;
  });

  fastify.delete('/:id', async (req: FastifyRequest<{ Params: { id: string }, Querystring: { tenantId?: string } }>, reply: FastifyReply) => {
    const { id } = req.params;
    const tenantId = req.query.tenantId || 'default';

    await AgentRepository.delete(id, tenantId);
    return reply.status(204).send();
  });
}
