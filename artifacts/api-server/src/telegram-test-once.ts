import { randomUUID } from 'node:crypto';
import type { Config } from './config';
import type { Database } from './db/database';
import { issueAiTestPermit, providerAuthorization } from './ai-test-permit';
import { SkynetCore } from '../../skynet/src/core/skynet-core';
import { ProviderManager } from '../../skynet/src/core/provider-manager';
import { agents } from '../../skynet/src/data/skynet';
import { ZaiProvider, publicModels } from './zai-provider';
import { processTelegramOutbox } from './telegram-outbox';

export async function linkedOwnerIds(db: Database): Promise<string[]> {
  const result = await db.driver.query('SELECT user_id FROM telegram_links ORDER BY user_id LIMIT 2');
  return result.rows.map(row => String(row.user_id));
}

export async function singleLinkedOwner(db: Database): Promise<string> {
  const owners = await linkedOwnerIds(db);
  if (owners.length !== 1) throw new Error('Exactly one linked Telegram owner is required');
  return owners[0];
}

export function parseLinkedTestArgs(args: string[]): string {
  if (args.length !== 5 || args[0] !== '--linked' || args[2] !== '--apply' || args[3] !== '--allow-paid-api' || args[4] !== '--limit=1') {
    throw new Error('telegram-test-once requires --linked <model> --apply --allow-paid-api --limit=1');
  }
  return args[1];
}

/** One explicit acceptance run. The database permit is never renewed or refunded. */
export async function testLinkedTelegramOnce(db: Database, original: Config, model: string, botToken: string, transport: typeof fetch) {
  if (original.authMode !== 'accounts' || !original.apiKey || !original.models.includes(model)) throw new Error('Invalid Telegram AI configuration');
  if (!/^[0-9]+:[A-Za-z0-9_-]{20,}$/.test(botToken)) throw new Error('TELEGRAM_BOT_TOKEN is required');
  const ownerId = await singleLinkedOwner(db);
  const pending = await db.pendingTelegramInbound(1);
  const item = pending[0];
  if (!item || item.userId !== ownerId) throw new Error('No pending message for the linked owner; no API request made');
  const config = { ...original, model, maxTokens: Math.min(original.maxTokens, 512), aiRequirePermit: true };
  // INSERT is atomic across competing CLI processes and rejects an existing permit,
  // including a used permit after a restart. Do not add retry/refill behavior here.
  await issueAiTestPermit(db, ownerId, model, config.maxTokens);
  if (!(await db.claimTelegramInbound(ownerId, item.updateId))) throw new Error('Message already claimed; no API request made');
  const requestId = randomUUID();
  const core = new SkynetCore({ models: publicModels(config), providerManager: new ProviderManager([
    new ZaiProvider(config, transport, providerAuthorization(db, config, ownerId)),
  ]) });
  const result = await core.process({
    requestId, conversationId: 'telegram-' + item.updateId,
    userMessage: item.text, selectedModel: model, selectedMode: 'Обычный',
    conversationHistory: [], relevantMemory: [], availableAgents: agents,
    availableTools: [], timestamp: new Date().toISOString(),
  });
  if (result.status !== 'success' || !result.responseText.trim()) {
    return { ownerId, requestId, updateId: item.updateId, model, completed: false, delivered: false,
      error: result.responseText.replaceAll(config.apiKey, '[redacted]').replaceAll(botToken, '[redacted]').slice(0,500),
      note: 'AI response failed; permit was not refunded. Inspect ai-permit-status; do not retry.' };
  }
  const outboxId = await db.completeTelegramInbound(ownerId, item.updateId, result.responseText);
  // Deliver only the reply produced by this run, never drain unrelated messages.
  const delivery = await processTelegramOutbox(db, ownerId, outboxId, botToken, transport, AbortSignal.timeout(30000));
  return { ownerId, requestId, updateId: item.updateId, model, outboxId, completed: true,
    responseLength: result.responseText.length, delivered: delivery.status === 'sent', delivery };
}
