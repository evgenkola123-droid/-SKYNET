import type { CoreModel, ModelRoute } from './types';

export type CoreTaskType = 'general' | 'analysis' | 'research' | 'coding' | 'creative' | 'automation' | 'calculation' | 'text-analysis' | 'time';

const demoModel: CoreModel = {
  id: 'demo',
  name: 'Demo Model',
  provider: 'SKYNET Demo',
  type: 'Демонстрационная',
  status: 'Локальная',
  context: '128K токенов',
};

export interface ModelRouter {
  choose(model: string, available: CoreModel[]): CoreModel | undefined;
  route(model: string, mode: string, taskType: CoreTaskType, available?: CoreModel[]): ModelRoute;
}

export const modelRouter: ModelRouter = {
  choose(model, available) {
    return available.find((item) => item.name === model) ?? available[0];
  },
  route(model, mode, taskType, available = [demoModel]) {
    const selected = model === 'Auto'
      ? available.find((item) => item.id !== 'auto') ?? demoModel
      : available.find((item) => item.name === model || item.id === model) ?? demoModel;
    const reason = model === 'Auto'
      ? `Auto выбрала ${selected.name} для режима «${mode}» и задачи «${taskType}».`
      : `Выбрана модель ${selected.name} для задачи «${taskType}».`;
    return { model: selected, reason, confidence: model === 'Auto' ? 0.98 : 1 };
  },
};
