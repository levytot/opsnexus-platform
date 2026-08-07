export enum ErrorCode {
  SUCCESS = '00000',
  VALIDATION_ERROR = '00001',
  RATE_LIMIT_EXCEEDED = '00002',
  RESOURCE_NOT_FOUND = '00003',

  AGENT_ORCHESTRATION_ERROR = 'A0100',
  NODE_EXECUTION_FAILED = 'A0110',
  CLASSIFIER_PARSE_FAILED = 'A0120',
  SOP_TEMPLATE_NOT_FOUND = 'A0130',
  WORKFLOW_RESUME_FAILED = 'A0140',
  REACT_ITERATION_EXCEEDED = 'A0150',

  VARIABLE_RESOLUTION_FAILED = 'V0200',
  VARIABLE_TYPE_MISMATCH = 'V0210',

  MCP_GATEWAY_DISCONNECTED = 'M0400',
  MCP_TOOL_EXECUTION_ERROR = 'M0410',
  MCP_CIRCUIT_OPEN = 'M0420',
  MCP_TIMEOUT = 'M0430',
  MCP_TOOL_NOT_FOUND = 'M0440',

  SECURITY_INTERCEPT_BLOCK = 'S0500',
  SECURITY_APPROVAL_REQUIRED = 'S0510',
  SECURITY_TENANT_ISOLATION_VIOLATION = 'S0520',

  INFRA_BOOTSTRAP_ERROR = 'F0600',
  INFRA_DB_CONNECTION_FAILED = 'F0610',
  INFRA_REDIS_CONNECTION_FAILED = 'F0620'
}

export class DomainException extends Error {
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'DomainException';
    this.code = code;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class MCPConnectionException extends DomainException {
  constructor(serverName: string, message: string) {
    super(ErrorCode.MCP_GATEWAY_DISCONNECTED, `Failed to connect to MCP server '${serverName}': ${message}`);
  }
}

export class AgentException extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super(ErrorCode.AGENT_ORCHESTRATION_ERROR, message, details);
  }
}
