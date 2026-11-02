import type { CoreModel, ProviderHealth, ProviderRequest, ProviderResponse } from './types';

export interface AIProvider {
  name: string;
  generate(request: ProviderRequest): Promise<ProviderResponse>;
  stream(request: ProviderRequest): AsyncGenerator<{ text: string }>;
  getModels(): Promise<CoreModel[]>;
  healthCheck(): Promise<ProviderHealth>;
}

type DemoProviderOptions = {
  delayMs?: number;
  fail?: boolean;
};

const demoModels: CoreModel[] = [
  { id: 'auto', name: 'Auto', provider: 'SKYNET Router', type: 'Маршрутизатор', status: 'Доступна', context: 'Динамический' },
  { id: 'demo', name: 'Demo Model', provider: 'SKYNET Demo', type: 'Демонстрационная', status: 'Локальная', context: '128K токенов' },
];

export class DemoProvider implements AIProvider {
  readonly name = 'DemoProvider';
  private readonly delayMs: number;
  private readonly fail: boolean;

  constructor(options: DemoProviderOptions = {}) {
    this.delayMs = options.delayMs ?? 24;
    this.fail = options.fail ?? false;
  }

  async generate(request: ProviderRequest): Promise<ProviderResponse> {
    if (this.fail) throw new Error('DemoProvider имитировал ошибку генерации.');
    if (this.delayMs) await new Promise((resolve) => setTimeout(resolve, this.delayMs * 2));
    const parts = [
      'Демо-ответ SKYNET готов.',
      `Запрос обработан в режиме «${request.request.selectedMode}».`,
      `Маршрут: ${request.model.name}.`,
      request.agent.agent ? `Агент: ${request.agent.agent.name}.` : 'Специализированный агент не выбран.',
      request.tools.length ? `Инструменты: ${request.tools.map((tool) => tool.toolId).join(', ')}.` : 'Инструменты не использовались.',
    ];
    return { text: parts.join(' ') };
  }

  async *stream(request: ProviderRequest): AsyncGenerator<{ text: string }> {
    const response = await this.generate(request);
    const words = response.text.split(' ');
    let text = '';
    for (const word of words) {
      text += `${text ? ' ' : ''}${word}`;
      if (this.delayMs) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
      yield { text };
    }
  }

  async getModels() {
    return demoModels;
  }

  async healthCheck() {
    return { ok: !this.fail, provider: this.name };
  }
}

export class ProviderManager {
  private readonly providers = new Map<string, AIProvider>();

  constructor(providers: AIProvider[] = [new DemoProvider()]) {
    providers.forEach((provider) => this.register(provider));
  }

  register(provider: AIProvider) {
    this.providers.set(provider.name, provider);
  }

  active(name?: string) {
    return name ? this.providers.get(name) ?? null : this.providers.values().next().value ?? null;
  }

  async getModels() {
    const provider = this.active();
    return provider ? provider.getModels() : [];
  }
}

export const providerManager = new ProviderManager();