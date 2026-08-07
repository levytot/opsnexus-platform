import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { TaskEventRepository } from '../../infra/db/repositories/task_event.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';

export async function taskEventRoutes(fastify: FastifyInstance) {
  // GET /api/v1/tasks/:taskId/events - Get all events for a specific task
  fastify.get('/:taskId/events', async (req: FastifyRequest<{ Params: { taskId: string } }>, reply: FastifyReply) => {
    const { taskId } = req.params;
    
    if (!taskId) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'taskId is required');
    }

    const events = await TaskEventRepository.findByTaskId(taskId);
    return reply.code(200).send({ events });
  });
}
