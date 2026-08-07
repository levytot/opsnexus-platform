export interface McpToolResult {
  content: Array<{ type: string; text?: string; [key: string]: any }>;
  isError?: boolean;
}

export interface McpSystemConfig {
  name: string;
  url: string;
  timeoutMs: number;
  maxRetries: number;
}

export interface ToolDescriptor {
  system: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  isDestructive: boolean;
  requiresApproval: boolean;
  category: string;
}

export interface IMcpClientPool {
  registerSystem(config: McpSystemConfig): Promise<void>;
  executeTool(system: string, tool: string, args: Record<string, unknown>): Promise<McpToolResult>;
  discoverTools(system: string): Promise<ToolDescriptor[]>;
  discoverAllTools(): Promise<ToolDescriptor[]>;
  getRegisteredSystems(): string[];
  healthCheck(system: string): Promise<boolean>;
  disconnectAll(): Promise<void>;
}
