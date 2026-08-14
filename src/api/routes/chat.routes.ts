import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { ChatRepository } from '../../infra/db/repositories/chat.repository';
import { DomainException, ErrorCode } from '../../core/exceptions/domain.exception';
import { getChatEngine } from '../../agent/chat-graph';
import { McpToolRepository } from '../../infra/db/repositories/mcp_tool.repository';
import { HumanMessage } from '@langchain/core/messages';
import { logger } from '../../infra/logger/pino.logger';

export async function chatRoutes(fastify: FastifyInstance) {
  
  // POST /api/v1/chats/sessions - Create a new chat session
  fastify.post('/sessions', async (req: FastifyRequest<{ Body: { tenantId: string; userId: string; title?: string; agentId?: string } }>, reply: FastifyReply) => {
    const { tenantId, userId, title, agentId } = req.body;
    
    if (!tenantId || !userId) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'tenantId and userId are required');
    }

    const session = await ChatRepository.create({ tenantId, userId, title, agentId });
    return reply.code(201).send(session);
  });

  // GET /api/v1/chats/sessions - List chat sessions for a user
  fastify.get('/sessions', async (req: FastifyRequest<{ Querystring: { tenantId: string; userId: string } }>, reply: FastifyReply) => {
    const { tenantId, userId } = req.query;
    
    if (!tenantId || !userId) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'tenantId and userId are required');
    }

    const sessions = await ChatRepository.list(tenantId, userId);
    return { sessions };
  });

  // GET /api/v1/chats/sessions/:sessionId/messages - Retrieve message history
  fastify.get('/sessions/:sessionId/messages', async (req: FastifyRequest<{ Params: { sessionId: string }; Querystring: { tenantId: string } }>, reply: FastifyReply) => {
    const { sessionId } = req.params;
    const { tenantId } = req.query;

    if (!tenantId) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'tenantId is required');
    }

    const messages = await ChatRepository.getMessages(sessionId, tenantId);
    return { messages };
  });

  // POST /api/v1/chats/sessions/:sessionId/messages - Add a new user message & invoke Chat-Engine
  fastify.post('/sessions/:sessionId/messages', async (req: FastifyRequest<{ Params: { sessionId: string }; Body: { tenantId: string; role: 'user' | 'assistant' | 'system'; content: string; contentType?: 'text' | 'markdown' | 'tool_result'; taskId?: string; parentMessageId?: string; metadata?: any } }>, reply: FastifyReply) => {
    const { sessionId } = req.params;
    const body = req.body;

    if (!body.tenantId || !body.content || !body.role) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'tenantId, role and content are required');
    }

    // 1. Add User Message to DB
    const message = await ChatRepository.addMessage({
      chatId: sessionId,
      tenantId: body.tenantId,
      role: body.role,
      content: body.content,
      contentType: body.contentType,
      taskId: body.taskId,
      parentMessageId: body.parentMessageId,
      metadata: body.metadata
    });

    if (body.role !== 'user') {
      return reply.code(201).send(message);
    }

    // 2. Retrieve history and map to LangChain format for Chat-Engine
    const history = await ChatRepository.getMessages(sessionId, body.tenantId);
    const messages = history.map(m => {
      if (m.role === 'user') {
        return new HumanMessage(m.content);
      } else {
        return new HumanMessage(m.content); // Simplified fallback mapping
      }
    });

    // 3. Load active tools
    const allowedTools = await McpToolRepository.findActiveTools();

    // 4. Fire & forget Chat-Engine invocation
    const chatEngine = getChatEngine();
    
    setImmediate(async () => {
      try {
        const resultState = await chatEngine.invoke({
          chatId: sessionId,
          tenantId: body.tenantId,
          userId: 'system_user', // Fallback or dynamic
          messages: messages,
          intentDetected: null,
          matchedDefinitionId: null,
          taskIdTriggered: null,
          responseContent: null,
          availableTools: allowedTools,
          iteration: 0,
          traceSeq: 1
        }, { configurable: { thread_id: sessionId } });

        // Save reply assistant message to DB
        if (resultState.responseContent) {
          await ChatRepository.addMessage({
            chatId: sessionId,
            tenantId: body.tenantId,
            role: 'assistant',
            content: resultState.responseContent,
            contentType: 'text',
            taskId: resultState.taskIdTriggered || undefined
          });
        }
      } catch (err: any) {
        logger.error({ sessionId, err }, 'Failed running Chat-Engine');
        await ChatRepository.addMessage({
          chatId: sessionId,
          tenantId: body.tenantId,
          role: 'assistant',
          content: `Sorry, I encountered an error: ${err.message}`
        });
      }
    });

    return reply.code(201).send(message);
  });
}
