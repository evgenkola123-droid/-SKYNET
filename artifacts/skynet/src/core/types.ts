export type CoreStatus = 'success' | 'error' | 'cancelled';

export type CoreModel = {
  id: string;
  name: string;
  provider: string;
  type: string;
  status: string;
  context: string;
};

export type CoreAgent = {
  id: string;
  name: string;
  description?: string;
  detail?: string;
  tone?: string;
  status?: string;
};

export type CoreMemoryEntry = {
  id: string;
  category: string;
  title: string;
  text: string;
  updated?: string;
};

export type CoreChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time?: string;
};

export type CoreTool = {
  id: string;
  name: string;
  description: string;
  category: string;
  enabled: boolean;
  execute(input: string): CoreToolResult | Promise<CoreToolResult>;
};

export type CoreToolResult = {
  toolId: string;
  output: string;
  success: boolean;
};

export type CoreRequestContext = {
  requestId: string;
  conversationId: string;
  userMessage: string;
  selectedModel: string;
  selectedMode: string;
  conversationHistory: CoreChatMessage[];
  relevantMemory: CoreMemoryEntry[];
  availableAgents: CoreAgent[];
  availableTools: CoreTool[];
  timestamp: string;
  selectedAgent?: string;
  signal?: AbortSignal;
  fileContext?: string;
};

export type ModelRoute = {
  model: CoreModel;
  reason: string;
  confidence: number;
};

export type AgentRoute = {
  agent: CoreAgent | null;
  reason: string;
  task: string;
  steps: string[];
};

export type CoreTraceEntry = {
  timestamp: string;
  requestId: string;
  stage: string;
  message: string;
  metadata: Record<string, unknown>;
};

export type BuiltContext = {
  text: string;
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  estimatedTokens: number;
  truncated: boolean;
};

export type ProviderRequest = {
  request: CoreRequestContext;
  model: CoreModel;
  context: BuiltContext;
  agent: AgentRoute;
  tools: CoreToolResult[];
};

export type ProviderResponse = {
  text: string;
};

export type ProviderHealth = {
  ok: boolean;
  provider: string;
};

export type CoreResponse = {
  requestId: string;
  responseText: string;
  model: string;
  mode: string;
  agent: string | null;
  toolsUsed: string[];
  memoryUsed: string[];
  contextSummary: string;
  processingTime: number;
  route: string;
  status: CoreStatus;
  trace: CoreTraceEntry[];
};

export type CoreStreamChunk = {
  requestId: string;
  text: string;
  done: boolean;
  response?: CoreResponse;
};