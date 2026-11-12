import { eventData } from '@/core/event-stream';
import type { ChatMessage, SkynetModel } from '@/data/skynet';
import { api, csrfHeaders } from './api';
export type ChatEvent =
  | { type: 'start'; user: ChatMessage; answerId: string; requestId: string }
  | { type: 'delta'; text: string }
  | { type: 'error'; error: string }
  | { type: 'review-error'; error: string }
  | { type: 'done'; message: ChatMessage };
export const chatService = {
  getModels() { return api<SkynetModel[]>('/models'); },
  async *streamResponse(input: { conversationId: string; text: string; model: string; mode: string; agent: string; fileIds: string[]; review: boolean }, signal: AbortSignal): AsyncGenerator<ChatEvent> {
    const response = await fetch('/api/chat', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...csrfHeaders() }, body: JSON.stringify(input), signal });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) window.dispatchEvent(new Event('skynet:logout'));
      throw new Error(data.error || 'Не удалось отправить сообщение.');
    }
    if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('Сервер вернул неверный формат ответа.');
    let done = false;
    for await (const data of eventData(response.body)) { const event = JSON.parse(data) as ChatEvent; if (event.type === 'done') done = true; yield event; }
    if (!done) throw new Error('Соединение прервано. Обновите разговор перед повторной отправкой.');
  },
};
