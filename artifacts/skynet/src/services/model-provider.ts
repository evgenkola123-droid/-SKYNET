import type { ChatMessage, SkynetModel } from '@/data/skynet';

export interface ModelProvider {
  getModels(): Promise<SkynetModel[]>;
  sendMessage(messages: ChatMessage[], model: string, mode: string): Promise<ChatMessage>;
  streamMessage(messages: ChatMessage[], model: string, mode: string): AsyncGenerator<ChatMessage>;
}
