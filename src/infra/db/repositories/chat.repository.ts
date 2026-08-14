import { DatabasePool } from '../pg-pool';

export interface IChatRecord {
  id: string;
  tenantId: string;
  userId: string;
  title?: string;
  agentId?: string;
  messageCount: number;
  lastMessageAt?: Date;
  status: 'active' | 'archived' | 'deleted';
  createdAt: Date;
  updatedAt: Date;
}

export interface IChatMessageRecord {
  id: string;
  chatId: string;
  tenantId: string;
  seq: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  contentType: 'text' | 'markdown' | 'tool_result';
  taskId?: string;
  parentMessageId?: string;
  metadata: any;
  createdAt: Date;
}

export class ChatRepository {
  public static async create(data: { tenantId: string; userId: string; title?: string; agentId?: string }): Promise<IChatRecord> {
    const query = `
      INSERT INTO opsn_chats (tenant_id, user_id, title, agent_id, status)
      VALUES ($1, $2, $3, $4, 'active')
      RETURNING 
        id, tenant_id AS "tenantId", user_id AS "userId", title, agent_id AS "agentId",
        message_count AS "messageCount", last_message_at AS "lastMessageAt", status,
        created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const res = await DatabasePool.query(query, [data.tenantId, data.userId, data.title || null, data.agentId || null]);
    return res.rows[0];
  }

  public static async findById(id: string, tenantId: string): Promise<IChatRecord | null> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", user_id AS "userId", title, agent_id AS "agentId",
        message_count AS "messageCount", last_message_at AS "lastMessageAt", status,
        created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_chats
      WHERE id = $1 AND tenant_id = $2
    `;
    const res = await DatabasePool.query(query, [id, tenantId]);
    return res.rows[0] || null;
  }

  public static async list(tenantId: string, userId: string): Promise<IChatRecord[]> {
    const query = `
      SELECT 
        id, tenant_id AS "tenantId", user_id AS "userId", title, agent_id AS "agentId",
        message_count AS "messageCount", last_message_at AS "lastMessageAt", status,
        created_at AS "createdAt", updated_at AS "updatedAt"
      FROM opsn_chats
      WHERE tenant_id = $1 AND user_id = $2 AND status = 'active'
      ORDER BY last_message_at DESC NULLS LAST, created_at DESC
    `;
    const res = await DatabasePool.query(query, [tenantId, userId]);
    return res.rows;
  }

  public static async addMessage(data: { chatId: string; tenantId: string; role: 'user' | 'assistant' | 'system'; content: string; contentType?: 'text' | 'markdown' | 'tool_result'; taskId?: string; parentMessageId?: string; metadata?: any }): Promise<IChatMessageRecord> {
    return DatabasePool.transaction(async (client) => {
      // Get next sequence number
      const seqRes = await client.query(`
        SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM opsn_chat_messages WHERE chat_id = $1
      `, [data.chatId]);
      const nextSeq = seqRes.rows[0].next_seq;

      // Insert message
      const msgQuery = `
        INSERT INTO opsn_chat_messages (chat_id, tenant_id, seq, role, content, content_type, task_run_id, parent_message_id, metadata)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING
          id, chat_id AS "chatId", tenant_id AS "tenantId", seq, role, content,
          content_type AS "contentType", task_run_id AS "taskId", parent_message_id AS "parentMessageId",
          metadata, created_at AS "createdAt"
      `;
      const msgValues = [
        data.chatId,
        data.tenantId,
        nextSeq,
        data.role,
        data.content,
        data.contentType || 'text',
        data.taskId || null,
        data.parentMessageId || null,
        data.metadata ? JSON.stringify(data.metadata) : '{}'
      ];
      const msgRes = await client.query(msgQuery, msgValues);
      const insertedMessage = msgRes.rows[0];

      // Update chat stats
      await client.query(`
        UPDATE opsn_chats
        SET message_count = message_count + 1, last_message_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND tenant_id = $2
      `, [data.chatId, data.tenantId]);

      return insertedMessage;
    });
  }

  public static async getMessages(chatId: string, tenantId: string): Promise<IChatMessageRecord[]> {
    const query = `
      SELECT
        id, chat_id AS "chatId", tenant_id AS "tenantId", seq, role, content,
        content_type AS "contentType", task_run_id AS "taskId", parent_message_id AS "parentMessageId",
        metadata, created_at AS "createdAt"
      FROM opsn_chat_messages
      WHERE chat_id = $1 AND tenant_id = $2
      ORDER BY seq ASC
    `;
    const res = await DatabasePool.query(query, [chatId, tenantId]);
    return res.rows;
  }
}
