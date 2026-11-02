import type { CoreTool, CoreToolResult } from './types';

const calculatorExpression = (input: string) => {
  const match = input.match(/(?:посчитай|вычисли|calculate|calculator)?\s*([-+*/().\d\s]{3,})/i);
  return match?.[1]?.trim() || input.trim();
};

function calculate(input: string) {
  const expression = calculatorExpression(input);
  const tokens = expression.match(/\d+(?:\.\d+)?|[()+\-*/]/g);
  if (!tokens || tokens.join('') !== expression.replace(/\s+/g, '')) throw new Error('Поддерживаются только простые математические выражения.');
  let position = 0;
  const parsePrimary = (): number => {
    const token = tokens[position++];
    if (token === '(') {
      const result = parseAdditive();
      if (tokens[position++] !== ')') throw new Error('Не закрыта скобка.');
      return result;
    }
    if (token === '-') return -parsePrimary();
    const result = Number(token);
    if (!Number.isFinite(result)) throw new Error('Не удалось прочитать число.');
    return result;
  };
  const parseMultiplicative = (): number => {
    let result = parsePrimary();
    while (tokens[position] === '*' || tokens[position] === '/') {
      const operator = tokens[position++];
      const right = parsePrimary();
      if (operator === '/' && right === 0) throw new Error('Деление на ноль невозможно.');
      result = operator === '*' ? result * right : result / right;
    }
    return result;
  };
  const parseAdditive = (): number => {
    let result = parseMultiplicative();
    while (tokens[position] === '+' || tokens[position] === '-') {
      const operator = tokens[position++];
      const right = parseMultiplicative();
      result = operator === '+' ? result + right : result - right;
    }
    return result;
  };
  const result = parseAdditive();
  if (position !== tokens.length) throw new Error('Выражение содержит неподдерживаемую часть.');
  return Number.isInteger(result) ? String(result) : result.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

const createTool = (tool: CoreTool): CoreTool => tool;

export const defaultTools: CoreTool[] = [
  createTool({
    id: 'calculator',
    name: 'Калькулятор',
    description: 'Вычисляет простые математические выражения.',
    category: 'Логика',
    enabled: true,
    execute(input) {
      try {
        return { toolId: 'calculator', output: `Результат: ${calculate(input)}`, success: true };
      } catch (error) {
        return { toolId: 'calculator', output: error instanceof Error ? error.message : 'Ошибка вычисления.', success: false };
      }
    },
  }),
  createTool({
    id: 'text-analyzer',
    name: 'Анализатор текста',
    description: 'Считает символы, слова и предложения.',
    category: 'Текст',
    enabled: true,
    execute(input) {
      const words = input.trim() ? input.trim().split(/\s+/).length : 0;
      const sentences = input.match(/[.!?…]+/g)?.length ?? (input.trim() ? 1 : 0);
      return { toolId: 'text-analyzer', output: `Символов: ${input.length}; слов: ${words}; предложений: ${sentences}.`, success: true };
    },
  }),
  createTool({
    id: 'time',
    name: 'Время в Москве',
    description: 'Возвращает текущее локальное время приложения.',
    category: 'Система',
    enabled: true,
    execute() {
      return {
        toolId: 'time',
        output: new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Europe/Moscow' }).format(new Date()),
        success: true,
      };
    },
  }),
];

export interface ToolManager {
  register(tool: CoreTool): void;
  list(): CoreTool[];
  enabled(toolIds: string[]): string[];
  toggle(toolIds: string[], toolId: string): string[];
  selectForRequest(message: string, available: CoreTool[]): CoreTool[];
  execute(tools: CoreTool[], input: string): Promise<CoreToolResult[]>;
}

export function createToolManager(initialTools: CoreTool[] = defaultTools): ToolManager {
  const registry = new Map(initialTools.map((tool) => [tool.id, tool]));
  return {
    register(tool) {
      registry.set(tool.id, tool);
    },
    list() {
      return [...registry.values()];
    },
    enabled(toolIds) {
      return toolIds.filter((id) => registry.get(id)?.enabled);
    },
    toggle(toolIds, toolId) {
      return toolIds.includes(toolId) ? toolIds.filter((id) => id !== toolId) : [...toolIds, toolId];
    },
    selectForRequest(message, available) {
      const normalized = message.toLowerCase();
      const selected = available.filter((tool) => {
        if (!tool.enabled) return false;
        if (tool.id === 'calculator') return /посчитай|вычисли|калькулятор|calculate|calculator|\d\s*[+*/-]\s*\d/i.test(normalized);
        if (tool.id === 'text-analyzer') return /анализ текста|символов|слов|предложений|text-analyzer/i.test(normalized);
        if (tool.id === 'time') return /который час|текущее время|локальное время|время сейчас|\btime\b/i.test(normalized);
        return false;
      });
      return selected;
    },
    async execute(tools, input) {
      return Promise.all(tools.map((tool) => tool.execute(input)));
    },
  };
}

export const toolManager = createToolManager();