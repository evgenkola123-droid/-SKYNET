import type { AIProvider } from '../../skynet/src/core/provider-manager';
import type { ProviderRequest, CoreModel } from '../../skynet/src/core/types';
import { eventData } from '../../skynet/src/core/event-stream';
import type { Config } from './config';

export function publicModels(config: Config): CoreModel[] {
  const ordered = [config.model, ...config.models.filter(id => id !== config.model)];
  return [{ id: 'auto', name: 'Auto', provider: 'Z.ai', type: `По умолчанию: ${config.model}`, status: config.apiKey ? 'Настроена' : 'Нужен API-ключ', context: 'До 48 000 символов в приложении' }, ...ordered.map(id => ({ id, name: id, provider: 'Z.ai', type: id === 'glm-4.5-flash' ? 'Flash' : 'По тарифу Z.ai', status: config.apiKey ? 'Настроена' : 'Нужен API-ключ', context: 'До 48 000 символов в приложении' }))];
}
export function providerError(status: number, code?: unknown): string {
  const details = typeof code === 'string' || typeof code === 'number' ? ` Код ${String(code).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 30)}.` : '';
  if (String(code) === '1113' || status === 402) return `Z.ai: недостаточно баланса или пакета ресурсов для выбранной модели (HTTP ${status}).${details}`;
  if (status === 401 || status === 403) return `Z.ai отклонил ключ или доступ к модели (HTTP ${status}).${details}`;
  if (status === 429) return `Z.ai временно ограничил частоту запросов или параллельность (HTTP 429).${details} Попробуйте позже.`;
  return `Не удалось получить ответ Z.ai (HTTP ${status}).${details}`;
}
export class ZaiProvider implements AIProvider {
  readonly name = 'Z.ai';
  constructor(private config: Config, private fetchImpl: typeof fetch = fetch, private authorize?: (model: string, requestId: string) => Promise<void>) {}
  async getModels() { return publicModels(this.config); }
  async healthCheck() { return { ok: !!this.config.apiKey, provider: this.name }; }
  async generate(request: ProviderRequest) { let text = ''; for await (const chunk of this.stream(request)) text = chunk.text; return { text }; }
  async *stream(request: ProviderRequest) {
    if (!this.config.apiKey) throw new Error('В Amvera не задан секрет ZAI_API_KEY.');
    const model = request.model.id === 'auto' ? this.config.model : request.model.id;
    if (!this.config.models.includes(model)) throw new Error('Выбранная модель не разрешена настройками сервера.');
    const timeout = AbortSignal.timeout(this.config.timeoutMs);
    const signal = request.request.signal ? AbortSignal.any([request.request.signal, timeout]) : timeout;
    if (signal.aborted) throw new Error('Запрос остановлен до обращения к Z.ai.');
    const body = {
      model, messages: request.context.messages, stream: true, max_tokens: this.config.maxTokens,
      ...(model === 'glm-4.7' || model === 'glm-4.6' ? { thinking: { type: request.request.selectedMode === 'Анализ' ? 'enabled' : 'disabled' } } : {}),
    };
    let response: Response;
    if (this.config.aiRequirePermit && !this.authorize) throw new Error('Разрешение на одиночный вызов ИИ не настроено.');
    await this.authorize?.(model, request.request.requestId);
    if (signal.aborted) throw new Error('Запрос остановлен до обращения к Z.ai.');
    try {
      response = await this.fetchImpl(`${this.config.apiBase}/chat/completions`, { method: 'POST', headers: { Authorization: `Bearer ${this.config.apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    } catch (error) {
      if (signal?.aborted) throw new Error('Запрос остановлен или превышено время ожидания.');
      throw new Error('Не удалось соединиться с Z.ai. Проверьте доступ сервера к API.');
    }
    if (!response.ok) {
      const detail = await response.json().catch(() => ({})) as { error?: { code?: unknown }; code?: unknown };
      throw new Error(providerError(response.status, detail.error?.code ?? detail.code));
    }
    if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('Z.ai вернул неверный формат потокового ответа.');
    let text = '';
    let finished = false;
    for await (const data of eventData(response.body)) {
      if (data === '[DONE]') { finished = true; break; }
      const item = JSON.parse(data);
      if (item.error) throw new Error(providerError(502, item.error.code));
      const choice = item.choices?.[0];
      if (typeof choice?.delta?.content === 'string') {
        text += choice.delta.content;
        if (text.length > 200_000) throw new Error('Ответ превысил допустимый размер.');
        yield { text };
      }
      if (choice?.finish_reason && !['stop', 'length'].includes(choice.finish_reason)) throw new Error('Z.ai не завершил ответ: запрос ограничен или произошла ошибка генерации.');
      if (choice?.finish_reason === 'length') throw new Error('Достигнут лимит длины ответа. Сохранён полученный текст; попросите продолжить.');
      if (choice?.finish_reason === 'stop') finished = true;
    }
    if (!finished) throw new Error('Соединение с Z.ai прервалось до завершения ответа.');
    if (!text.trim()) throw new Error('Z.ai вернул пустой ответ. Повторите запрос или выберите другую модель.');
  }
}
