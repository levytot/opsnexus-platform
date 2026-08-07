import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { SopRepository } from '../../infra/db/repositories/sop.repository';
import { McpSystemRepository } from '../../infra/db/repositories/mcp_system.repository';
import { McpToolRepository } from '../../infra/db/repositories/mcp_tool.repository';

// Helper function to validate MCP steps
async function validateSopSteps(steps: any[]): Promise<string | null> {
  if (!Array.isArray(steps)) return null;

  const systems = await McpSystemRepository.findAll();
  const systemMap = new Map(systems.map(s => [s.name, s.id]));
  
  for (const step of steps) {
    if (step.type === 'mcp_action' && step.system && step.action) {
      const systemId = systemMap.get(step.system);
      if (!systemId) {
        return `Validation Error: MCP System '${step.system}' not found.`;
      }
      
      const tools = await McpToolRepository.findBySystemId(systemId);
      const toolExists = tools.some(t => t.name === step.action);
      
      if (!toolExists) {
        return `Validation Error: MCP Tool '${step.action}' not found in system '${step.system}'.`;
      }
    }
  }
  return null;
}

export async function sopRoutes(fastify: FastifyInstance) {
  // GET /api/v1/sops - Get all active SOP templates
  fastify.get('/', async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const sops = await SopRepository.findAllActive();
      return { sops };
    } catch (error) {
      req.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch SOP templates' });
    }
  });

  // GET /api/v1/sops/:id - Get a specific SOP template
  fastify.get('/:id', async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    try {
      const sop = await SopRepository.findById(req.params.id);
      if (!sop) {
        return reply.status(404).send({ error: 'SOP template not found' });
      }
      return { sop };
    } catch (error) {
      req.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch SOP template' });
    }
  });

  // POST /api/v1/sops - Create a new SOP template
  fastify.post('/', async (req: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
    try {
      const body = req.body as any;
      if (body.steps) {
        const validationError = await validateSopSteps(body.steps);
        if (validationError) {
          return reply.status(400).send({ error: validationError });
        }
      }

      const newSop = await SopRepository.create(body as Parameters<typeof SopRepository.create>[0]);
      return reply.status(201).send({ sop: newSop });
    } catch (error) {
      req.log.error(error);
      return reply.status(500).send({ error: 'Failed to create SOP template' });
    }
  });

  // PUT /api/v1/sops/:id - Update an SOP template
  fastify.put('/:id', async (req: FastifyRequest<{ Params: { id: string }, Body: any }>, reply: FastifyReply) => {
    try {
      const body = req.body as any;
      // if (body.steps) {
      //   const validationError = await validateSopSteps(body.steps);
      //   if (validationError) {
      //     return reply.status(400).send({ error: validationError });
      //   }
      // }

      const updatedSop = await SopRepository.update(req.params.id, body as Parameters<typeof SopRepository.update>[1]);
      if (!updatedSop) {
        return reply.status(404).send({ error: 'SOP template not found' });
      }
      return { sop: updatedSop };
    } catch (error) {
      req.log.error(error);
      return reply.status(500).send({ error: 'Failed to update SOP template' });
    }
  });

  // DELETE /api/v1/sops/:id - Delete an SOP template
  fastify.delete('/:id', async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    try {
      const success = await SopRepository.delete(req.params.id);
      if (!success) {
        return reply.status(404).send({ error: 'SOP template not found' });
      }
      return reply.status(204).send();
    } catch (error) {
      req.log.error(error);
      return reply.status(500).send({ error: 'Failed to delete SOP template' });
    }
  });
}
