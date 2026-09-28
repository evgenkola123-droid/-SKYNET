import type { SkynetModel } from '@/data/skynet';

export interface ModelRouter {
  choose(model: string, available: SkynetModel[]): SkynetModel | undefined;
}

export const modelRouter: ModelRouter = {
  choose(model, available) {
    return available.find((item) => item.name === model) ?? available[0];
  },
};
