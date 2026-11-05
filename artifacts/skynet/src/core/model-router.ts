import type { CoreModel, ModelRoute } from './types';

export type CoreTaskType = 'general' | 'analysis' | 'research' | 'coding' | 'creative' | 'automation' | 'calculation' | 'text-analysis' | 'time';

const demoModel: CoreModel = {
  id: 'demo', name: 'Demo Model', provider: 'SKYNET Demo',
  type: 'Демонстрационная', status: 'Локальная', context: '128K токенов',
};

const highRisk = /(?:юридическ|судебн|медицинск|диагноз|лекарств|финансов|инвестиц|торгов(?:ый|ого) бот|безопасност|уязвимост|налогов|договор|плат[её]ж)/i;
const deepWork = /(?:архитектур|проектирован|отлад|рефактор|тестирован|исследован|сравнительн|проверь код|разработай|проведи анализ)/i;
const simpleWork = /(?:переведи|исправь опечат|сократи текст|перефразируй|поздоровайся|сколько слов)/i;

export type TaskTier = 'economy' | 'advanced';
export function classifyTask(taskType: CoreTaskType, mode: string, message = ''): TaskTier {
  if (mode === 'Анализ' || highRisk.test(message) || deepWork.test(message)) return 'advanced';
  if (['analysis', 'research', 'coding', 'automation'].includes(taskType)) return 'advanced';
  if (simpleWork.test(message)) return 'economy';
  return 'economy';
}

function rankModel(model: CoreModel): number {
  const name = (model.id + ' ' + model.name).toLowerCase();
  if (/glm-4\.7|glm-4\.6|glm-5/.test(name)) return 2;
  if (/glm-4\.5-flash|flash/.test(name)) return 0;
  return 1;
}

export interface ModelRouter {
  choose(model: string, available: CoreModel[]): CoreModel | undefined;
  route(model: string, mode: string, taskType: CoreTaskType, available?: CoreModel[], message?: string): ModelRoute;
}

export const modelRouter: ModelRouter = {
  choose(model, available) {
    return available.find((item) => item.name === model || item.id === model) ?? available[0];
  },
  route(model, mode, taskType, available = [demoModel], message = '') {
    const candidates = available.filter(item => item.id !== 'auto' && item.name !== 'Auto');
    const tier = classifyTask(taskType, mode, message);
    const ordered = [...candidates].sort((a, b) => rankModel(a) - rankModel(b));
    const selected = model === 'Auto'
      ? (tier === 'advanced' ? ordered[ordered.length - 1] : ordered[0]) ?? demoModel
      : candidates.find(item => item.name === model || item.id === model) ?? demoModel;
    const reason = model === 'Auto'
      ? `Auto: уровень ${tier}, модель ${selected.name}; классификация эвристическая, качество и стоимость не измерены.`
      : `Модель ${selected.name} выбрана пользователем.`;
    return { model: selected, reason, confidence: model === 'Auto' ? 0.5 : 1 };
  },
};
