import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { TaskRepository } from '../../infra/db/repositories/task.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';

export async function taskRoutes(fastify: FastifyInstance) {
  
  fastify.get('/', async (req: FastifyRequest<{ Querystring: { tenantId?: string } }>, reply: FastifyReply) => {
    const tenantId = req.query.tenantId || 'default';
    const tasks = await TaskRepository.list(tenantId);
    return { tasks };
  });

  fastify.get('/:id', async (req: FastifyRequest<{ Params: { id: string }, Querystring: { tenantId?: string } }>, reply: FastifyReply) => {
    const { id } = req.params;
    const tenantId = req.query.tenantId || 'default';
    const task = await TaskRepository.findById(id, tenantId);
    if (!task) {
      throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, `Task ${id} not found`);
    }
    return task;
  });

  fastify.post('/', async (req: FastifyRequest<{ Body: { tenantId?: string, name: string, description?: string, objective: string, executionMode?: 'pending' | 'deterministic' | 'autonomous', sopTemplateId?: string, agentId?: string, defaultInputs?: any, timeoutSeconds?: number, maxRetries?: number, riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL', status?: 'active' | 'disabled' | 'archived', userId?: string } }>, reply: FastifyReply) => {
    const body = req.body;
    
    if (!body.name || !body.objective) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'name and objective are required');
    }

    const task = await TaskRepository.create({
      tenantId: body.tenantId || 'default',
      createdBy: body.userId,
      name: body.name,
      description: body.description,
      objective: body.objective,
      executionMode: body.executionMode || 'pending',
      sopTemplateId: body.sopTemplateId,
      agentId: body.agentId,
      defaultInputs: body.defaultInputs,
      timeoutSeconds: body.timeoutSeconds,
      maxRetries: body.maxRetries,
      riskLevel: body.riskLevel,
      status: body.status
    });

    return reply.status(201).send(task);
  });

  fastify.put('/:id', async (req: FastifyRequest<{ Params: { id: string }, Body: Record<string, any> }>, reply: FastifyReply) => {
    const { id } = req.params;
    const body = req.body;
    const tenantId = body.tenantId || 'default';

    const task = await TaskRepository.update(id, tenantId, body);
    if (!task) {
      throw new DomainException(ErrorCode.RESOURCE_NOT_FOUND, `Task ${id} not found`);
    }

    return task;
  });
}
