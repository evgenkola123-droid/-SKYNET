import type { CoreAgent } from './types';

export type AgentRole = 'research' | 'coding' | 'creative' | 'automation' | 'reviewer';
export type AgentTemplate = { id: AgentRole; title: string; instructions: string; allowedTools: readonly string[] };

export const agentTemplates: readonly AgentTemplate[] = [
  { id: 'research', title: 'Аналитик', instructions: 'Разделяй проверенные факты, предположения и неизвестное. Не утверждай, что выполнил веб-поиск без инструмента.', allowedTools: ['calculator', 'text-analyzer', 'time'] },
  { id: 'coding', title: 'Программист', instructions: 'Проверяй входные данные и ошибки. Не заявляй об успешных тестах, если они не запускались.', allowedTools: ['calculator', 'text-analyzer'] },
  { id: 'creative', title: 'Редактор', instructions: 'Сохраняй факты из исходного текста. Не добавляй вымышленные источники.', allowedTools: ['text-analyzer'] },
  { id: 'automation', title: 'Планировщик', instructions: 'Отделяй план от выполненных действий. Не утверждай о внешних операциях без подтверждения.', allowedTools: ['calculator', 'time'] },
  { id: 'reviewer', title: 'Проверяющий', instructions: 'Ищи логические ошибки, противоречия и недоказанные утверждения. Указывай, что именно не проверено.', allowedTools: ['calculator', 'text-analyzer'] },
] as const;

export function agentTemplateFor(agent: CoreAgent | null): AgentTemplate | undefined {
  return agentTemplates.find(template => template.id === agent?.id);
}

export function permittedAgentTools(agent: CoreAgent | null, toolIds: readonly string[]): string[] {
  const template = agentTemplateFor(agent);
  if (!template) return [];
  return toolIds.filter(id => template.allowedTools.includes(id));
}
