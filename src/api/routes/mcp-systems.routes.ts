import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { McpSystemRepository } from '../../infra/db/repositories/mcp_system.repository';
import { McpToolRepository } from '../../infra/db/repositories/mcp_tool.repository';

export async function mcpSystemRoutes(fastify: FastifyInstance) {
  // 1. Get all MCP systems
  fastify.get('/', async (req: FastifyRequest, reply: FastifyReply) => {
    const systems = await McpSystemRepository.findAll();
    return { systems };
  });

  // 2. Discover tools directly from the remote MCP system (does not save to DB)
  fastify.post('/:id/discover', async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = req.params;
    
    const system = await McpSystemRepository.findById(id);
    if (!system) {
      return reply.code(404).send({ error: 'System not found' });
    }

    const { McpClientPool } = require('../../mcp/client-pool');
    const mcpPool = McpClientPool.getInstance();
    
    try {
      // Pass the config directly to register the system if it hasn't been already
      await mcpPool.registerSystem({
        name: system.name,
        url: system.url
      });
      const discoveredTools = await mcpPool.discoverTools(system.name);
      return { status: 'success', tools: discoveredTools };
    } catch (err: any) {
      req.log.error({ err }, 'Failed to connect to MCP server');
      return reply.code(502).send({ error: 'Failed to connect to MCP Server', details: err.message });
    }
  });

  // Add tool manually to the platform database
  fastify.post('/:id/tools', async (req: FastifyRequest<{ Params: { id: string }, Body: { name: string, description: string, input_schema?: any, output_schema?: any, is_destructive?: boolean, requires_approval?: boolean, category?: string } }>, reply: FastifyReply) => {
    const { id } = req.params;
    const { name, description, input_schema = {}, output_schema = null, is_destructive = false, requires_approval = false, category = 'read' } = req.body;
    
    const tool = await McpToolRepository.upsert({
      systemId: id,
      tenantId: null,
      name,
      description,
      inputSchema: input_schema,
      outputSchema: output_schema,
      isDestructive: is_destructive,
      requiresApproval: requires_approval,
      category
    });
    
    return tool;
  });

  // 3. Create a new MCP system
  fastify.post('/', async (req: FastifyRequest<{ Body: { name: string, display_name: string, description: string, url: string } }>, reply: FastifyReply) => {
    const { name, display_name, description, url } = req.body;
    const system = await McpSystemRepository.create({
      name,
      displayName: display_name,
      description,
      url,
      tenantId: null,
      authType: 'none',
      status: 'active'
    });
    return system;
  });

  // Update an existing MCP system
  fastify.put('/:id', async (req: FastifyRequest<{ Params: { id: string }, Body: { name?: string, display_name?: string, description?: string, url?: string } }>, reply: FastifyReply) => {
    const { id } = req.params;
    const { name, display_name, description, url } = req.body;

    const updates: any = {};
    if (name !== undefined) updates.name = name;
    if (display_name !== undefined) updates.displayName = display_name;
    if (description !== undefined) updates.description = description;
    if (url !== undefined) updates.url = url;

    if (Object.keys(updates).length === 0) {
      return reply.code(400).send({ error: 'No fields to update' });
    }

    const updatedSystem = await McpSystemRepository.update(id, updates);
    if (!updatedSystem) {
      return reply.code(404).send({ error: 'System not found' });
    }
    return updatedSystem;
  });

  // 4. Get tools for a specific system
  fastify.get('/:id/tools', async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = req.params;
    const tools = await McpToolRepository.findBySystemId(id);
    return { tools };
  });

  // 5. Update an existing MCP tool
  fastify.put('/tools/:toolId', async (req: FastifyRequest<{ Params: { toolId: string }, Body: { description?: string, isDestructive?: boolean, requiresApproval?: boolean, category?: string, input_schema?: any, output_schema?: any } }>, reply: FastifyReply) => {
    const { toolId } = req.params;
    const { description, isDestructive, requiresApproval, category, input_schema, output_schema } = req.body;
    
    const updates: any = {};
    if (description !== undefined) updates.description = description;
    if (isDestructive !== undefined) updates.isDestructive = isDestructive;
    if (requiresApproval !== undefined) updates.requiresApproval = requiresApproval;
    if (category !== undefined) updates.category = category;
    if (input_schema !== undefined) updates.inputSchema = input_schema;
    if (output_schema !== undefined) updates.outputSchema = output_schema;

    if (Object.keys(updates).length === 0) {
      return reply.code(400).send({ error: 'No fields to update' });
    }

    const updatedTool = await McpToolRepository.update(toolId, updates);
    if (!updatedTool) {
      return reply.code(404).send({ error: 'Tool not found' });
    }
    
    return updatedTool;
  });
}
