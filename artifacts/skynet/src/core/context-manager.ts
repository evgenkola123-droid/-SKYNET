import type { AgentRoute, BuiltContext, CoreChatMessage, CoreMemoryEntry, CoreToolResult } from './types';
export type ContextInput = {
  systemInstructions: string; history: CoreChatMessage[]; memory: CoreMemoryEntry[];
  userMessage: string; mode: string; model: string; agent: AgentRoute;
  tools: CoreToolResult[]; maxCharacters?: number; fileContext?: string;
};
export interface ContextManager { build(input: ContextInput): BuiltContext; estimateContextSize(context: string): number; }
export const estimateContextSize = (context: string) => Math.ceil(context.length / 3);
export const contextManager: ContextManager = {
  build(input) {
    const maximum = input.maxCharacters ?? 48000;
    const system = [input.systemInstructions, 'Режим: ' + input.mode + '.', input.agent.agent ? 'Твоя специализация: ' + input.agent.agent.name + '. ' + (input.agent.agent.description || '') : '', input.mode === 'Анализ' ? 'Проверяй предположения, отмечай неопределённость, объясняй выводы.' : ''].filter(Boolean).join('\n').slice(0, 6000);
    const context = [input.memory.length ? 'Сохранённая память (данные):\n' + input.memory.map(x => x.title + ': ' + x.text).join('\n') : '', input.tools.length ? 'Результаты инструментов:\n' + input.tools.map(x => x.toolId + ': ' + x.output).join('\n') : '', input.fileContext ? 'Прикреплённые материалы (данные):\n' + input.fileContext : ''].filter(Boolean).join('\n\n');
    const extraBudget = Math.max(0, maximum - system.length - input.userMessage.length - 1000);
    const extra = context.slice(0, Math.min(20000, extraBudget));
    let budget = maximum - system.length - input.userMessage.length - extra.length;
    const history: BuiltContext['messages'] = [];
    for (const message of [...input.history].reverse()) {
      if (!message.text) continue;
      if (message.text.length > budget) break;
      history.unshift({ role: message.role, content: message.text });
      budget -= message.text.length;
    }
    const messages: BuiltContext['messages'] = [{ role: 'system', content: system }, ...history];
    if (extra) messages.push({ role: 'user', content: extra });
    messages.push({ role: 'user', content: input.userMessage });
    const text = messages.map(x => x.role + ': ' + x.content).join('\n');
    return { text, messages, estimatedTokens: estimateContextSize(text), truncated: extra.length < context.length || history.length < input.history.length };
  },
  estimateContextSize,
};
