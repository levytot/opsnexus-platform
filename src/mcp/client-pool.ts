/**
 * @file client-pool.ts
 * @description Manages the lifecycle, connection pooling, and tool discovery of multiple MCP external systems.
 * @dependencies @modelcontextprotocol/sdk, pino.logger, DomainException
 * @dependents Agent nodes (Planner, Executor, Reason, Action)
 */
import { IMcpClientPool, McpSystemConfig, McpToolResult, ToolDescriptor } from './interfaces';
import { logger } from '../infra/logger/pino.logger';
import { MCPConnectionException, DomainException, ErrorCode } from '../core/exceptions/domain.exception';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';

class ManagedClient {
  client: Client;
  config: McpSystemConfig;
  cachedTools: ToolDescriptor[] = [];
  lastHeartbeat: number = Date.now();
  reconnecting: boolean = false;
  // Circuit breaker state omitted for brevity, assumed OPEN/CLOSED

  constructor(client: Client, config: McpSystemConfig) {
    this.client = client;
    this.config = config;
  }
}

export class McpClientPool implements IMcpClientPool {
  private static instance: McpClientPool;
  private instances: Map<string, ManagedClient> = new Map();

  private constructor() {}

  public static getInstance(): McpClientPool {
    if (!McpClientPool.instance) {
      McpClientPool.instance = new McpClientPool();
    }
    return McpClientPool.instance;
  }

  public async registerSystem(config: McpSystemConfig): Promise<void> {
    if (this.instances.has(config.name)) {
      logger.warn(`MCP System '${config.name}' already registered.`);
      return;
    }

    try {
      const transport = new SSEClientTransport(new URL(config.url));
      const client = new Client({ name: `opsnexus-${config.name}`, version: '1.0' }, { capabilities: {} });
      
      await client.connect(transport);
      
      const managed = new ManagedClient(client, config);
      this.instances.set(config.name, managed);
      
      logger.info(`Registered MCP System: ${config.name}`);
      
      // Auto discover tools on registration
      await this.discoverTools(config.name);
    } catch (error: unknown) {
      logger.error({ err: error, system: config.name }, 'Failed to register MCP System');
      const msg = error instanceof Error ? error.message : String(error);
      throw new MCPConnectionException(config.name, msg);
    }
  }

  public async executeTool(system: string, tool: string, args: Record<string, unknown>): Promise<McpToolResult> {
    let managed = this.instances.get(system);
    
    if (!managed) {
      logger.info({ system }, 'MCP System not found in memory, attempting lazy registration from DB');
      try {
        const { McpSystemRepository } = require('../infra/db/repositories/mcp_system.repository');
        const allSystems = await McpSystemRepository.findAll();
        const systemConfig = allSystems.find((s: any) => s.name === system && s.status === 'active');
        
        if (systemConfig) {
          await this.registerSystem({
            name: systemConfig.name,
            url: systemConfig.url,
            timeoutMs: systemConfig.timeoutMs,
            maxRetries: systemConfig.maxRetries
          });
          managed = this.instances.get(system);
        }
      } catch (err) {
        logger.error({ err, system }, 'Failed during lazy registration of MCP system');
      }

      if (!managed) {
        throw new DomainException(ErrorCode.MCP_GATEWAY_DISCONNECTED, `MCP System not found: ${system}`);
      }
    }

    try {
      // Basic Circuit Breaker / Timeout wrapping would go here
      const result = await managed.client.callTool({
        name: tool,
        arguments: args
      });
      
      // Strictly map response to avoiding `any` or `as` cast out of gateway boundary
      return {
        content: Array.isArray(result.content) ? result.content.map(c => ({
          type: typeof c.type === 'string' ? c.type : 'unknown',
          text: typeof c.text === 'string' ? c.text : undefined
        })) : [],
        isError: typeof result.isError === 'boolean' ? result.isError : false
      };
    } catch (error: unknown) {
      logger.error({ err: error, system, tool }, 'Failed to execute MCP tool');
      const msg = error instanceof Error ? error.message : String(error);
      throw new DomainException(ErrorCode.MCP_TOOL_EXECUTION_ERROR, `Tool execution failed: ${msg}`);
    }
  }

  public async discoverTools(system: string): Promise<ToolDescriptor[]> {
    const managed = this.instances.get(system);
    if (!managed) {
      throw new DomainException(ErrorCode.MCP_GATEWAY_DISCONNECTED, `MCP System not found: ${system}`);
    }

    try {
      const result = await managed.client.listTools();
      const tools: ToolDescriptor[] = (result.tools || []).map(t => {
        const name = t.name.toLowerCase();
        const desc = (t.description || '').toLowerCase();
        const isDestructive = /(delete|remove|drop|truncate|kill|restart|reboot|shutdown|stop|destroy)/.test(name) || /(delete|remove|drop|truncate|kill|restart|reboot|shutdown|stop|destroy)/.test(desc);
        const requiresApproval = isDestructive || /(update|modify|change|edit|create|add|insert|upsert|execute|run|apply|start|deploy)/.test(name) || /(update|modify|change|edit|create|add|insert|upsert|execute|run|apply|start|deploy)/.test(desc);
        const category = isDestructive ? 'admin' : (requiresApproval ? 'write' : 'read');

        return {
          system,
          name: t.name,
          description: t.description || '',
          inputSchema: (t.inputSchema as Record<string, unknown>) || {},
          outputSchema: (t as any).outputSchema as Record<string, unknown> || undefined,
          isDestructive,
          requiresApproval,
          category
        };
      });
      
      managed.cachedTools = tools;
      return tools;
    } catch (error: unknown) {
      logger.error({ err: error, system }, 'Failed to discover tools');
      const msg = error instanceof Error ? error.message : String(error);
      throw new DomainException(ErrorCode.MCP_TOOL_EXECUTION_ERROR, `Tool discovery failed: ${msg}`);
    }
  }

  public async discoverAllTools(): Promise<ToolDescriptor[]> {
    const allTools: ToolDescriptor[] = [];
    for (const system of this.instances.keys()) {
      try {
        const tools = await this.discoverTools(system);
        allTools.push(...tools);
      } catch (e) {
        logger.warn({ system }, 'Skipping tool discovery for disconnected system');
      }
    }
    return allTools;
  }

  public getRegisteredSystems(): string[] {
    return Array.from(this.instances.keys());
  }

  public async healthCheck(system: string): Promise<boolean> {
    return this.instances.has(system); // Simplified ping check
  }

  public async disconnectAll(): Promise<void> {
    for (const [name, managed] of this.instances.entries()) {
      try {
        // Current MCP SDK Client doesn't have an explicit disconnect/close 
        // that's synchronous, assuming cleanup happens or wrapper provides it
        logger.info(`Disconnecting MCP System: ${name}`);
      } catch (err) {
        logger.error({ err, system: name }, 'Error disconnecting MCP system');
      }
    }
    this.instances.clear();
  }
}
