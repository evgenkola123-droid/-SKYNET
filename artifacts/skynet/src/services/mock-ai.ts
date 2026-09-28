import type { ChatMessage } from '@/data/skynet';

export type AIModel = { id: string; name: string; provider: string };

const mockModels: AIModel[] = [
  { id: 'gpt-4o', name: 'GPT-4o', provider: 'OpenAI' },
  { id: 'claude-3-7', name: 'Claude 3.7 Sonnet', provider: 'Anthropic' },
  { id: 'gemini-2', name: 'Gemini 2.0 Flash', provider: 'Google' },
  { id: 'grok-3', name: 'Grok 3', provider: 'xAI' },
];

const replies = [
  'Понял. Я соберу это в ясный план и выделю первый шаг, с которого можно начать уже сейчас.',
  'Хороший фокус. В контексте SKYNET это можно разложить на три слоя: цель, контекст и действие.',
  'Принято. Я сохранил направление разговора и готов продолжить, когда добавится новый сигнал.',
];

export const mockAIProvider = {
  getModels: async (): Promise<AIModel[]> => {
    await new Promise((resolve) => setTimeout(resolve, 220));
    return mockModels;
  },
  sendMessage: async (messages: ChatMessage[], model: string, mode: string): Promise<ChatMessage> => {
    await new Promise((resolve) => setTimeout(resolve, 680));
    return {
      id: `assistant-${Date.now()}`,
      role: 'assistant',
      text: `${replies[messages.length % replies.length]} Режим «${mode}», модель ${model}.`,
      time: 'сейчас',
    };
  },
  streamMessage: async function* (messages: ChatMessage[], model: string, mode: string) {
    const response = await mockAIProvider.sendMessage(messages, model, mode);
    const words = response.text.split(' ');
    let text = '';
    for (const word of words) {
      text += `${text ? ' ' : ''}${word}`;
      await new Promise((resolve) => setTimeout(resolve, 24));
      yield { ...response, text };
    }
  },
};