import type { ChatMessage } from '@/data/skynet';
import { agents, models, type MemoryEntry } from '@/data/skynet';
import { SkynetCore } from '@/core/skynet-core';
import type { CoreMemoryEntry, CoreTraceEntry } from '@/core/types';
import { providerManager } from '@/core/provider-manager';
import { toolManager } from '@/core/tool-manager';

type StreamOptions = {
  conversationId?: string;
  relevantMemory?: CoreMemoryEntry[] | MemoryEntry[];
  requestId?: string;
  onTrace?: (entry: CoreTraceEntry) => void;
};

const core = new SkynetCore({
  models,
  toolManager,
});

export const chatService = {
  getModels() {
    return providerManager.getModels();
  },
  async *streamResponse(messages: ChatMessage[], model: string, mode: string, options: StreamOptions = {}): AsyncGenerator<ChatMessage> {
    const requestId = options.requestId ?? `request-${Date.now()}`;
    const userMessage = [...messages].reverse().find((message) => message.role === 'user')?.text ?? '';
    const request = {
      requestId,
      conversationId: options.conversationId ?? 'conversation-active',
      userMessage,
      selectedModel: model,
      selectedMode: mode,
      conversationHistory: messages,
      relevantMemory: options.relevantMemory ?? [],
      availableAgents: agents,
      availableTools: toolManager.list(),
      timestamp: new Date().toISOString(),
    };

    for await (const chunk of core.stream(request, options.onTrace)) {
      yield {
        id: `assistant-${requestId}`,
        role: 'assistant',
        text: chunk.text,
        time: 'сейчас',
      };
    }
  },
};
