import type { ChatMessage } from '@/data/skynet';
import { mockAIProvider } from '@/services/mock-ai';

export const chatService = {
  streamResponse(messages: ChatMessage[], model: string, mode: string) {
    return mockAIProvider.streamMessage(messages, model, mode);
  },
};
