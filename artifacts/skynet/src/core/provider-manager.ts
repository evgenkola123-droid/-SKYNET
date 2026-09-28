import type { ModelProvider } from '@/services/model-provider';

export interface ProviderManager {
  active(): ModelProvider | null;
}

export const providerManager: ProviderManager = {
  active: () => null,
};
