import type { Database } from './db/database';
import { sendTelegramText, splitTelegramText, type TelegramTransport } from './telegram-delivery';

/**
 * Explicitly invoked delivery worker; never called automatically on webhook.
 * An ambiguous send error is parked as uncertain rather than blindly retried.
 */
export async function processTelegramOutbox(
  db: Database,
  userId: string,
  messageId: string,
  botToken: string,
  transport: TelegramTransport,
  signal?: AbortSignal,
): Promise<{ status: 'sent' | 'uncertain' | 'not-claimed'; delivered: number }> {
  const claimed = await db.claimTelegramOutbox(userId, messageId);
  if (!claimed) return { status: 'not-claimed', delivered: 0 };
  let delivered = 0;
  try {
    const item = await db.telegramOutbox(userId, messageId);
    if (!item || item.status !== 'sending') throw new Error('Outbox claim lost');
    const chunks = splitTelegramText(item.text);
    for (let i = item.next_chunk; i < chunks.length; i++) {
      if (signal?.aborted) break;
      // Recheck the current binding before every chunk, including after
      // another worker or account owner changes the link.
      const link = await db.telegramLink(userId);
      const current = await db.telegramOutbox(userId, messageId);
      if (link?.chat_id !== item.chat_id || current?.status !== 'sending') break;
      const result = await sendTelegramText(botToken, item.chat_id, chunks[i], transport, signal);
      if (!result.ok) break;
      delivered++;
      const advanced = await db.advanceTelegramOutbox(userId, messageId, i + 1, i === chunks.length - 1);
      if (!advanced) break; // Unlink or cancellation may have changed the status.
    }
    const latest = await db.telegramOutbox(userId, messageId);
    if (latest?.status === 'sent') return { status: 'sent', delivered };
  } finally {
    await db.markTelegramOutboxUncertain(userId, messageId);
  }
  return { status: 'uncertain', delivered };
}

/**
 * Explicit operator-triggered, bounded delivery batch. No background timer.
 * Never retries uncertain or failed deliveries.
 */
export async function processTelegramOutboxBatch(
  db: Database,
  botToken: string,
  transport: TelegramTransport,
  limit = 10,
  signal?: AbortSignal,
): Promise<{ claimed: number; sent: number; uncertain: number }> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error('Invalid Telegram outbox batch limit');
  const jobs = await db.pendingTelegramOutbox(limit);
  let claimed = 0;
  let sent = 0;
  let uncertain = 0;
  for (const job of jobs) {
    if (signal?.aborted) break;
    const result = await processTelegramOutbox(db, job.userId, job.messageId, botToken, transport, signal);
    if (result.status === 'not-claimed') continue;
    claimed++;
    if (result.status === 'sent') sent++;
    else uncertain++;
  }
  return { claimed, sent, uncertain };
}
