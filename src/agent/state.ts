import { BaseMessage } from '@langchain/core/messages';
import { Annotation } from '@langchain/langgraph';

// Interface definitions based on the design doc
export interface ISopStep {
  id: string;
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

export interface TraceEntry {
  iteration: number;
  mode: "deterministic" | "autonomous";
  thought?: string;
  toolCalled?: string;
  toolArgs?: Record<string, unknown>;
  toolResult?: string;
  timestamp: number;
}

// Define the LangGraph State Annotation
export const PlatformStateAnnotation = Annotation.Root({
  // ── 通用 ──
  messages: Annotation<BaseMessage[]>({
    reducer: (curr, update) => curr.concat(update),
    default: () => [],
  }),
  tenantId: Annotation<string>({
    reducer: (curr, update) => update,
    default: () => "default",
  }),
  taskId: Annotation<string>({
    reducer: (curr, update) => update,
    default: () => "",
  }),
  executionMode: Annotation<"deterministic" | "autonomous" | "clarify" | "unclassified">({
    reducer: (curr, update) => update,
    default: () => "unclassified",
  }),
  classifierConfidence: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 0,
  }),
  matchedSopId: Annotation<string | null>({
    reducer: (curr, update) => update,
    default: () => null,
  }),

  // ── 确定性流水线专用 ──
  steps: Annotation<ISopStep[]>({
    reducer: (curr, update) => update, // Fully replace steps list or implement complex reducer if needed
    default: () => [],
  }),
  currentStepIndex: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 0,
  }),
  contextMap: Annotation<IRuntimeContext>({
    reducer: (curr, update) => ({ ...curr, ...update }),
    default: () => ({ inputs: {}, steps: {} }),
  }),

  // ── ReAct Agent 专用 ──
  availableTools: Annotation<ToolDescriptor[]>({
    reducer: (curr, update) => update,
    default: () => [],
  }),
  iteration: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 0,
  }),

  // ── 共享 ──
  requiresApproval: Annotation<boolean>({
    reducer: (curr, update) => update,
    default: () => false,
  }),
  executionTrace: Annotation<TraceEntry[]>({
    reducer: (curr, update) => curr.concat(update),
    default: () => [],
  }),
  globalErrorCount: Annotation<number>({
    reducer: (curr, update) => update,
    default: () => 0,
  }),
});

export type PlatformState = typeof PlatformStateAnnotation.State;
