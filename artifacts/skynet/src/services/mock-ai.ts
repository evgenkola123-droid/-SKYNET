import type { ChatMessage, SkynetModel } from '@/data/skynet';
import type { ModelProvider } from '@/services/model-provider';

const mockModels: SkynetModel[] = [
  { id: 'auto', name: 'Auto', provider: 'SKYNET Router', type: 'Маршрутизатор', status: 'Доступна', context: 'Динамический' },
  { id: 'demo', name: 'Demo Model', provider: 'SKYNET Demo', type: 'Демонстрационная', status: 'Локальная', context: '128K токенов' },
];

const replies = [
  'Понял. Я соберу это в ясный план и выделю первый шаг, с которого можно начать уже сейчас.',
  'Хороший фокус. В контексте SKYNET это можно разложить на три слоя: цель, контекст и действие.',
  'Принято. Я сохранил направление разговора и готов продолжить, когда добавится новый сигнал.',
];

export const mockAIProvider: ModelProvider = {
  getModels: async (): Promise<SkynetModel[]> => {
    await new Promise((resolve) => setTimeout(resolve, 220));
    return mockModels;
  },
  sendMessage: async (messages: ChatMessage[], model: string, mode: string): Promise<ChatMessage> => {
    await new Promise((resolve) => setTimeout(resolve, 680));
    return {
      id: `assistant-${Date.now()}`,
      role: 'assistant',
      text: `${replies[messages.length % replies.length]} Режим «${mode}», модель «${model}».`,
      time: 'сейчас',
    };
  },
  streamMessage: async function* (messages: ChatMessage[], model: string, mode: string): AsyncGenerator<ChatMessage> {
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