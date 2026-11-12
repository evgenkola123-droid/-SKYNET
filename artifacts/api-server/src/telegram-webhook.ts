import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Fail-closed Telegram webhook ingress primitives. The transport must verify
 * the secret before parsing or processing a Telegram update.
 * No network requests or user-account linking happen in this module.
 */
export function validTelegramWebhookSecret(expected: string, received: unknown): boolean {
  if (!expected || expected.length < 16 || expected.length > 256 || typeof received !== 'string') return false;
  if (received.length !== expected.length || received.length > 256) return false;
  const a = createHash('sha256').update(expected, 'utf8').digest();
  const b = createHash('sha256').update(received, 'utf8').digest();
  return timingSafeEqual(a, b);
}

export type TelegramTextUpdate = {
  updateId: number;
  chatId: string;
  senderId: string;
  text: string;
};

/** Accept only small private text messages, without treating Telegram identity as a SKYNET user. */
export function parseTelegramTextUpdate(value: unknown): TelegramTextUpdate | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const update = value as Record<string, unknown>;
  if (!Number.isSafeInteger(update.update_id) || (update.update_id as number) < 0) return null;
  const message = update.message;
  if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
  const m = message as Record<string, unknown>;
  const chat = m.chat as Record<string, unknown> | null;
  const from = m.from as Record<string, unknown> | null;
  if (!chat || !from || chat.type !== 'private') return null;
  if (!Number.isSafeInteger(chat.id) || !Number.isSafeInteger(from.id)) return null;
  if (typeof m.text !== 'string' || !m.text.trim() || m.text.length > 4000) return null;
  return { updateId: update.update_id as number, chatId: String(chat.id), senderId: String(from.id), text: m.text.trim() };
}
