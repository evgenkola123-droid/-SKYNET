import type { Conversation } from '@/data/skynet';

export interface ConversationManager {
  create(id: string): Conversation;
  sort(conversations: Conversation[]): Conversation[];
}

export const conversationManager: ConversationManager = {
  create: (id) => ({
    id,
    title: 'Без названия',
    createdAt: 'Только что',
    updatedAt: 'только что',
    lastMessage: 'Пока сообщений нет',
    messages: [],
  }),
  sort: (conversations) => [...conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
};
