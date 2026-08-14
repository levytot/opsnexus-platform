import { BaseMessage } from '@langchain/core/messages';
import { Annotation } from '@langchain/langgraph';

// Interface definitions based on the design doc
export interface ISopStep {
  id: string;
  type?: string;
  prompt?: string;
  output_schema?: Record<string, unknown>;
  system: string;
  action: string;
  params: Record<string, unknown>;
  status: "PENDING" | "RUNNING" | "SUCCESS" | "FAILED" | "SKIPPED";
  error?: string;
  retryCount: number;
  startedAt?: number;
  completedAt?: number;
}

export interface IRuntimeContext {
  inputs: Record<string, unknown>;
  steps: Record<string, { output: unknown }>;
}

export interface ToolDescriptor {
  system: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  isDestructive?: boolean;
  requiresApproval?: boolean;
  category?: string;
}

// ── Chat Engine State Class ──
export const ChatStateAnnotation = Annotation.Root({
  chatId: Annotation<string>({
    reducer: (curr, update) => update,
    default: () => "",
  }),
  tenantId: Annotation<string>({
    reducer: (curr, update) => update,
    default: () => "default",
  }),
  userId: Annotation<string>({
    reducer: (curr, update) => update,
    default: () => "",
  }),
  // Short-term chat history window/messages
  messages: Annotation<BaseMessage[]>({
    reducer: (curr, update) => curr.concat(update),
    default: () => [],
  }),
  // E.g., 'SOP_TRIGGERED', 'INFORMATIONAL_QUESTION'
  intentDetected: Annotation<string | null>({
    reducer: (curr, update) => update,
    default: () => null,
  }),
  // Associated opsn_task_definitions.id if match
  matchedDefinitionId: Annotation<string | null>({
    reducer: (curr, update) => update,
    default: () => null,
  }),
  // Instantiated opsn_tasks.id if triggered
  taskIdTriggered: Annotation<string | null>({
    reducer: (curr, update) => update,
    default: () => null,
  }),
  // Directly returned message content
  responseContent: Annotation<string | null>({
    reducer: (curr, update) => update,
    default: () => null,
  }),
  // ReAct Agent Specific within Chat
  availableTools: Annotation<ToolDescriptor[]>({
    reducer: (curr, update) => update,
    default: () => [],
  }),
  iteration: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 0,
  }),
  // Track sequence for trace logging within the request
  traceSeq: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 1,
  })
});

export type ChatState = typeof ChatStateAnnotation.State;


// ── Task Engine State Class ──
export const TaskStateAnnotation = Annotation.Root({
  taskId: Annotation<string>({
    reducer: (curr, update) => update,
    default: () => "",
  }),
  tenantId: Annotation<string>({
    reducer: (curr, update) => update,
    default: () => "default",
  }),
  definitionId: Annotation<string | null>({
    reducer: (curr, update) => update,
    default: () => null,
  }),
  // 'chat', 'manual', 'schedule', 'api'
  origin: Annotation<string>({
    reducer: (curr, update) => update,
    default: () => "manual",
  }),
  // 'deterministic' or 'autonomous'
  planType: Annotation<string>({
    reducer: (curr, update) => update,
    default: () => "autonomous",
  }),
  // Steps loaded from SOP template
  steps: Annotation<ISopStep[]>({
    reducer: (curr, update) => update,
    default: () => [],
  }),
  currentStepIndex: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 0,
  }),
  // Safe runtime execution state
  context: Annotation<Record<string, any>>({
    reducer: (curr, update) => ({ ...curr, ...update }),
    default: () => ({}),
  }),
  // ReAct Agent messages/history during autonomous mode of the Task
  messages: Annotation<BaseMessage[]>({
    reducer: (curr, update) => curr.concat(update),
    default: () => [],
  }),
  availableTools: Annotation<ToolDescriptor[]>({
    reducer: (curr, update) => update,
    default: () => [],
  }),
  iteration: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 0,
  }),
  pendingApproval: Annotation<boolean>({
    reducer: (curr, update) => update,
    default: () => false,
  }),
  requiresApproval: Annotation<boolean>({
    reducer: (curr, update) => update,
    default: () => false,
  }),
  errors: Annotation<string[]>({
    reducer: (curr, update) => curr.concat(update),
    default: () => [],
  }),
  globalErrorCount: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 0,
  }),
  traceSeq: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 1,
  })
});

export type TaskState = typeof TaskStateAnnotation.State;
