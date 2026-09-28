import type { ChatMessage, MemoryEntry } from '@/data/skynet';

export interface ContextManager {
  build(messages: ChatMessage[], memory: MemoryEntry[]): string;
}

export const contextManager: ContextManager = {
  build(messages, memory) {
    return `Сообщений: ${messages.length}; записей памяти: ${memory.length}`;
  },
};
