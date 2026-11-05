import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export type TelegramLink = { ownerId: string; chatId: string; senderId: string; createdAt: number };
type PendingLink = { ownerId: string; digest: Buffer; expiresAt: number };

/**
 * In-memory pairing logic only. Production must use a transactional, durable
 * PostgreSQL store with one-time consumption and ownership constraints.
 */
export class TelegramLinkRegistry {
  private readonly pending = new Map<string, PendingLink>();
  private readonly linked = new Map<string, TelegramLink>();

  issue(ownerId: string, now = Date.now()): string {
    if (!ownerId.trim()) throw new Error('Неизвестный пользователь.');
    const token = randomBytes(24).toString('base64url');
    this.pending.set(ownerId, { ownerId, digest: createHash('sha256').update(token).digest(), expiresAt: now + 10 * 60_000 });
    return token;
  }

  consume(ownerId: string, token: string, chatId: string, senderId: string, now = Date.now()): TelegramLink | null {
    if (!ownerId || !chatId || !senderId || !token || token.length > 128) return null;
    const pending = this.pending.get(ownerId);
    if (!pending || pending.expiresAt <= now) return null;
    const received = createHash('sha256').update(token).digest();
    if (!timingSafeEqual(pending.digest, received)) return null;
    if ([...this.linked.values()].some(link => link.chatId === chatId && link.ownerId !== ownerId)) return null;
    this.pending.delete(ownerId);
    const link = { ownerId, chatId, senderId, createdAt: now };
    this.linked.set(ownerId, link);
    return link;
  }

  get(ownerId: string): TelegramLink | undefined { return this.linked.get(ownerId); }
  unlink(ownerId: string): boolean { this.pending.delete(ownerId); return this.linked.delete(ownerId); }
}
