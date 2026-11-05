import type { Database } from './db/database';

export type TelegramResponder = (input: { userId: string; text: string; updateId: number }) => Promise<string>;

/**
 * Process a bounded batch of queued Telegram updates with an injected responder.
 * The responder is not invoked on webhook ingress. Failed jobs stay in
 * 'processing' for explicit operator recovery, preventing duplicate model calls.
 */
export async function processTelegramInbox(
  db: Database,
  respond: TelegramResponder,
  limit = 20,
): Promise<{ claimed: number; completed: number; failed: number }> {
  const pending = await db.pendingTelegramInbound(limit);
  let claimed = 0;
  let completed = 0;
  let failed = 0;
  for (const item of pending) {
    if (!(await db.claimTelegramInbound(item.userId, item.updateId))) continue;
    claimed++;
    try {
      const answer = await respond(item);
      const persisted = await db.completeTelegramInbound(item.userId, item.updateId, answer);
      if (!persisted) throw new Error('Telegram inbound completion rejected');
      completed++;
    } catch {
      // No automatic retry: model calls and delivery may have side effects.
      failed++;
    }
  }
  return { claimed, completed, failed };
}
