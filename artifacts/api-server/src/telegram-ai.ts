import { randomUUID } from 'node:crypto';
import type { Config } from './config';
import type { Database } from './db/database';
import { SkynetCore } from '../../skynet/src/core/skynet-core';
import { ProviderManager } from '../../skynet/src/core/provider-manager';
import { agents } from '../../skynet/src/data/skynet';
import { ZaiProvider, publicModels } from './zai-provider';
import { providerAuthorization } from './ai-test-permit';
import { processTelegramInbox } from './telegram-inbox';

/**
 * Explicit opt-in batch processing. No timers or webhook-triggered model calls.
 * Uses the linked account's own workspace settings and conversation context
 * only when separately implemented; for now each Telegram message is isolated.
 */
export async function processTelegramAiBatch(
  db: Database,
  config: Config,
  fetchImpl: typeof fetch,
  limit = 10,
): Promise<{ claimed: number; completed: number; failed: number }> {
  if (!config.apiKey) throw new Error('ZAI_API_KEY is required for Telegram AI processing');
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error('Telegram AI batch limit must be 1..10');
  return processTelegramInbox(db, async item => {
    // Account-scoped quota shared by concurrent workers via PostgreSQL.
    // The quota is consumed before calling the paid provider.
    await db.rateLimit('telegram-ai:' + item.userId, 20, 3600000);
    const state = await db.read(item.userId);
    const core = new SkynetCore({ models: publicModels(config), providerManager: new ProviderManager([
      new ZaiProvider(config, fetchImpl, providerAuthorization(db, config, item.userId)),
    ]) });
    const result = await core.process({
      requestId: randomUUID(),
      conversationId: 'telegram-' + item.updateId,
      userMessage: item.text,
      selectedModel: state.settings.model,
      selectedMode: 'Обычный',
      conversationHistory: [],
      relevantMemory: [],
      availableAgents: agents,
      availableTools: [],
      timestamp: new Date().toISOString(),
    });
    if (result.status !== 'success' || !result.responseText.trim()) {
      throw new Error('Telegram AI response was not successful');
    }
    return result.responseText;
  }, limit);
}

