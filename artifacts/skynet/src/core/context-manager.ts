import type { AgentRoute, BuiltContext, CoreChatMessage, CoreMemoryEntry, CoreToolResult } from './types';

export type ContextInput = {
  systemInstructions: string;
  history: CoreChatMessage[];
  memory: CoreMemoryEntry[];
  userMessage: string;
  mode: string;
  model: string;
  agent: AgentRoute;
  tools: CoreToolResult[];
  maxCharacters?: number;
};

export interface ContextManager {
  build(input: ContextInput): BuiltContext;
  estimateContextSize(context: string): number;
}

export const estimateContextSize = (context: string) => Math.ceil(context.length / 4);

export const contextManager: ContextManager = {
  build(input) {
    const sections = [
      `Системные инструкции: ${input.systemInstructions}`,
      `Режим: ${input.mode}`,
      `Модель: ${input.model}`,
      `История:\n${input.history.map((message) => `${message.role}: ${message.text}`).join('\n') || 'нет'}`,
      `Релевантная память:\n${input.memory.map((entry) => `${entry.title}: ${entry.text}`).join('\n') || 'нет'}`,
      `Агент: ${input.agent.agent?.name ?? 'не выбран'}`,
      `Результаты инструментов:\n${input.tools.map((tool) => `${tool.toolId}: ${tool.output}`).join('\n') || 'нет'}`,
      `Текущий запрос: ${input.userMessage}`,
    ];
    const fullText = sections.join('\n\n');
    const maxCharacters = input.maxCharacters ?? 6000;
    const text = fullText.length > maxCharacters ? `${fullText.slice(0, maxCharacters - 1)}…` : fullText;
    return { text, estimatedTokens: estimateContextSize(text), truncated: text.length < fullText.length };
  },
  estimateContextSize,
};
