import type { AgentRoute, CoreAgent } from './types';

type AgentRule = {
  id: string;
  keywords: string[];
  task: string;
  reason: string;
  steps: string[];
};

const rules: AgentRule[] = [
  {
    id: 'coding',
    keywords: ['код', 'программ', 'ошибк', 'функц', 'typescript', 'python', 'javascript', 'tsconfig', 'bug'],
    task: 'Разработка и разбор технической задачи',
    reason: 'В запросе обнаружены признаки программирования или отладки.',
    steps: ['Уточнить технический контекст', 'Предложить решение', 'Проверить крайние случаи'],
  },
  {
    id: 'creative',
    keywords: ['текст', 'сценар', 'музык', 'изображ', 'идея', 'дизайн', 'концепц', 'creative'],
    task: 'Создание и развитие идеи',
    reason: 'Запрос связан с текстом, визуалом или креативной разработкой.',
    steps: ['Собрать направление', 'Предложить несколько вариантов', 'Уточнить выбранный стиль'],
  },
  {
    id: 'automation',
    keywords: ['автоматизац', 'последовательност', 'workflow', 'сценарий действий', 'процесс'],
    task: 'Проектирование повторяемого процесса',
    reason: 'Запрос описывает автоматизацию или последовательность действий.',
    steps: ['Разложить процесс на шаги', 'Определить входы и выходы', 'Собрать демонстрационный сценарий'],
  },
  {
    id: 'research',
    keywords: ['исследован', 'анализ информац', 'сравн', 'поиск фактов', 'факты', 'источник', 'изуч'],
    task: 'Исследование и сравнение информации',
    reason: 'Запрос требует исследования, сравнения или проверки фактов.',
    steps: ['Сформулировать критерии', 'Собрать факты', 'Сравнить результаты'],
  },
];

export interface AgentRouter {
  resolve(agentId: string, available: CoreAgent[]): CoreAgent | undefined;
  route(message: string, available: CoreAgent[]): AgentRoute;
}

export const agentRouter: AgentRouter = {
  resolve(agentId, available) {
    return available.find((agent) => agent.id === agentId);
  },
  route(message, available) {
    const normalized = message.toLowerCase();
    const rule = rules.find((candidate) => available.some(agent => agent.id === candidate.id) && candidate.keywords.some((keyword) => normalized.includes(keyword)));
    if (!rule) {
      return {
        agent: null,
        reason: 'Для этого запроса специализированный агент не требуется.',
        task: 'Общий запрос',
        steps: [],
      };
    }
    return {
      agent: available.find((agent) => agent.id === rule.id)!,
      reason: rule.reason,
      task: rule.task,
      steps: rule.steps,
    };
  },
};
