import type { CoreChatMessage } from './types';

export interface ConversationManager {
  normalizeHistory(messages: CoreChatMessage[]): CoreChatMessage[];
  summarize(messages: CoreChatMessage[]): string;
}

export const conversationManager: ConversationManager = {
  normalizeHistory: (messages) => messages.slice(-40),
  summarize: (messages) => `${messages.length} сообщений в текущем разговоре`,
};
