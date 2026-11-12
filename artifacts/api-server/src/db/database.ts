import { Pool } from 'pg';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import type { WorkspaceState } from '../../../skynet/src/data/skynet';
import { Store, emptyState } from '../store';
import { migrations } from './migrations';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export interface Sql {
  query(sql: string, values?: unknown[]): Promise<{ rows: any[] }>;
}
export interface SqlDriver extends Sql {
  transaction<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
export function postgresDriver(connectionString: string): SqlDriver {
  const pool = new Pool({ connectionString, max: 10, connectionTimeoutMillis: 5000, statement_timeout: 15000, idle_in_transaction_session_timeout: 20000 });
  pool.on('error', () => console.error('PostgreSQL pool connection error'));
  return {
    query: (sql, values) => pool.query(sql, values),
    async transaction(fn) {
      const client = await pool.connect();
      try { await client.query('BEGIN'); const value = await fn(client); await client.query('COMMIT'); return value; }
      catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
      finally { client.release(); }
    },
    close: () => pool.end(),
  };
}
export type Control = {
  leases: { conversationId: string; requestId: string; answerId: string; expiresAt: number }[];
  calls: number[];
};
export interface WorkspaceBackend {
  read(userId: string): Promise<WorkspaceState>;
  change<T>(userId: string, fn: (state: WorkspaceState, control: Control) => T): Promise<T>;
}
export function validateWorkspace(value: unknown): asserts value is WorkspaceState {
  const s = value as WorkspaceState;
  if (!s || !Array.isArray(s.conversations) || !Array.isArray(s.memory) || !Array.isArray(s.files) || !Array.isArray(s.logs) ||
    !s.settings || typeof s.settings.name !== 'string' || typeof s.settings.timezone !== 'string' ||
    typeof s.settings.model !== 'string' || typeof s.settings.memoryEnabled !== 'boolean') throw new Error('Invalid workspace');
  const unique = (rows: { id: string }[]) => rows.every(x => typeof x.id === 'string' && x.id.length > 0 && x.id.length <= 100) && new Set(rows.map(x => x.id)).size === rows.length;
  if (!unique(s.conversations) || !unique(s.memory) || !unique(s.files) ||
    s.conversations.some(c => typeof c.title !== 'string' || !Array.isArray(c.messages) || !unique(c.messages) || c.messages.some(m => !['user', 'assistant'].includes(m.role) || typeof m.text !== 'string' || typeof m.time !== 'string')) ||
    s.memory.some(m => typeof m.text !== 'string' || typeof m.title !== 'string') ||
    s.files.some(f => typeof f.content !== 'string' || typeof f.name !== 'string')) throw new Error('Invalid workspace data');
  if (Buffer.byteLength(JSON.stringify(s)) > 25_000_000) throw new HttpError(413, 'Хранилище заполнено. Экспортируйте и удалите старые данные.');
}
export class LegacyBackend implements WorkspaceBackend {
  private control: Control = { leases: [], calls: [] };
  constructor(public store: Store) {}
  async read() { return this.store.read(); }
  async change<T>(_userId: string, fn: (state: WorkspaceState, control: Control) => T) {
    const control = structuredClone(this.control);
    let result!: T;
    this.store.update(state => { result = fn(state, control); validateWorkspace(state); });
    this.control = control;
    return result;
  }
}
export class Database implements WorkspaceBackend {
  constructor(public driver: SqlDriver) {}
  async migrate() {
    await this.driver.transaction(async sql => {
      // Serialize migrations across independent deployment processes.
      await sql.query('SELECT pg_advisory_xact_lock(72849101)');
      await sql.query('CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      const existing = new Set((await sql.query('SELECT version FROM schema_migrations')).rows.map(x => x.version));
      for (const migration of migrations) if (!existing.has(migration.version)) {
        await sql.query(migration.sql);
        await sql.query('INSERT INTO schema_migrations(version) VALUES ($1)', [migration.version]);
      }
    });
  }
  async ready() {
    const result = await this.driver.query('SELECT version FROM schema_migrations ORDER BY version');
    if (JSON.stringify(result.rows.map(row => row.version)) !== JSON.stringify(migrations.map(m => m.version))) throw new Error('Database migrations required');
  }
  async read(userId: string) {
    const { rows } = await this.driver.query('SELECT data FROM workspaces WHERE user_id=$1', [userId]);
    if (!rows.length) throw new HttpError(404, 'Рабочее пространство не найдено.');
    validateWorkspace(rows[0].data);
    return rows[0].data as WorkspaceState;
  }
  async change<T>(userId: string, fn: (state: WorkspaceState, control: Control) => T) {
    return this.driver.transaction(async sql => {
      const { rows } = await sql.query('SELECT data, control FROM workspaces WHERE user_id=$1 FOR UPDATE', [userId]);
      if (!rows.length) throw new HttpError(404, 'Рабочее пространство не найдено.');
      const state = rows[0].data as WorkspaceState;
      const control = rows[0].control as Control;
      const result = fn(state, control);
      validateWorkspace(state);
      await sql.query('UPDATE workspaces SET data=$2, control=$3, revision=revision+1, updated_at=now() WHERE user_id=$1', [userId, JSON.stringify(state), JSON.stringify(control)]);
      return result;
    });
  }
  async createAccount(username: string, salt: string, passwordHash: string) {
    const id = randomUUID();
    try {
      await this.driver.transaction(async sql => {
        await sql.query('INSERT INTO accounts(id,username,salt,password_hash) VALUES ($1,$2,$3,$4)', [id, username, salt, passwordHash]);
        const state = emptyState(); state.settings.name = username;
        await sql.query('INSERT INTO workspaces(user_id,data) VALUES ($1,$2)', [id, JSON.stringify(state)]);
      });
    } catch (e) { if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'Имя пользователя занято.'); throw e; }
    return id;
  }
  async account(username: string) {
    return (await this.driver.query('SELECT id,username,salt,password_hash FROM accounts WHERE username=$1', [username])).rows[0] as { id: string; username: string; salt: string; password_hash: string } | undefined;
  }
  async rateLimit(key: string, limit: number, windowMs: number) {
    const now = Date.now();
    await this.driver.query('DELETE FROM rate_buckets WHERE expires_at < $1', [now]);
    const result = await this.driver.query(`
      INSERT INTO rate_buckets(key,hits,expires_at) VALUES ($1,1,$2)
      ON CONFLICT(key) DO UPDATE SET hits=rate_buckets.hits+1
      WHERE rate_buckets.hits < $3 RETURNING hits`, [key, now + windowMs, limit]);
    if (!result.rows.length) throw new HttpError(429, 'Слишком много попыток. Повторите позже.');
  }
  async saveSession(tokenHash: string, userId: string, expires: number) {
    await this.driver.query('DELETE FROM sessions WHERE expires_at < $1', [Date.now()]);
    await this.driver.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,$3)', [tokenHash, userId, expires]);
  }
  async session(tokenHash: string) {
    const row = (await this.driver.query('SELECT user_id,expires_at FROM sessions WHERE token_hash=$1 AND expires_at>$2', [tokenHash, Date.now()])).rows[0];
    return row ? { userId: row.user_id as string, expires: Number(row.expires_at) } : undefined;
  }
  async revokeSession(tokenHash: string) { await this.driver.query('DELETE FROM sessions WHERE token_hash=$1', [tokenHash]); }
  private async telegramTransaction<T>(userId: string, fn: (sql: Sql) => Promise<T>) {
    return this.driver.transaction(async sql => {
      await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [userId]);
      return fn(sql);
    });
  }
  async issueTelegramPairing(userId: string, now = Date.now()): Promise<string> {
    const token = randomBytes(24).toString('base64url');
    const hash = createHash('sha256').update(token).digest('hex');
    await this.driver.query(`
      INSERT INTO telegram_pairing(user_id,token_hash,expires_at) VALUES ($1,$2,$3)
      ON CONFLICT(user_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at
    `, [userId, hash, now + 600000]);
    return token;
  }
  async consumeTelegramPairing(token: string, chatId: string, senderId: string, now = Date.now(), updateId?: number): Promise<boolean> {
    if (!/^[A-Za-z0-9_-]{32}$/.test(token) || !/^-?\d{1,20}$/.test(chatId) || !/^\d{1,20}$/.test(senderId)) return false;
    const hash = createHash('sha256').update(token).digest('hex');
    return this.driver.transaction(async sql => {
      const rows = await sql.query('SELECT user_id FROM telegram_pairing WHERE token_hash=$1 AND expires_at>$2', [hash, now]);
      if (!rows.rows.length) return false;
      const userId = rows.rows[0].user_id;
      await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [userId]);
      if (!(await sql.query('SELECT user_id FROM telegram_pairing WHERE token_hash=$1 AND expires_at>$2 FOR UPDATE', [hash, now])).rows.length) return false;
      if (updateId !== undefined) {
        if (!Number.isSafeInteger(updateId) || updateId < 0) return false;
        const seen = await sql.query('INSERT INTO telegram_updates(update_id,chat_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING update_id', [updateId, chatId]);
        if (!seen.rows.length) return false;
      }
      const linked = await sql.query(`
        INSERT INTO telegram_links(user_id,chat_id,sender_id) VALUES ($1,$2,$3)
        ON CONFLICT DO NOTHING RETURNING user_id
      `, [userId, chatId, senderId]);
      if (!linked.rows.length) return false;
      await sql.query('DELETE FROM telegram_pairing WHERE user_id=$1', [userId]);
      return true;
    });
  }
  async telegramLink(userId: string) {
    const result = await this.driver.query('SELECT chat_id,sender_id FROM telegram_links WHERE user_id=$1', [userId]);
    return result.rows[0] as { chat_id: string; sender_id: string } | undefined;
  }
  async unlinkTelegram(userId: string) {
    await this.telegramTransaction(userId, async sql => {
      await sql.query('DELETE FROM telegram_pairing WHERE user_id=$1', [userId]);
      await sql.query("UPDATE telegram_inbox SET status='failed' WHERE user_id=$1 AND status IN ('pending','processing')", [userId]);
      await sql.query("UPDATE telegram_outbox SET status='failed',updated_at=now() WHERE user_id=$1 AND status='pending'", [userId]);
      await sql.query("UPDATE telegram_outbox SET status='uncertain',updated_at=now() WHERE user_id=$1 AND status='sending'", [userId]);
      await sql.query('DELETE FROM telegram_links WHERE user_id=$1', [userId]);
    });
  }
  async enqueueTelegramInbound(updateId: number, chatId: string, senderId: string, message: string): Promise<'accepted' | 'duplicate' | 'unlinked'> {
    if (!Number.isSafeInteger(updateId) || updateId < 0 || !message.trim() || message.length > 4000) {
      throw new HttpError(400, 'Некорректное сообщение Telegram.');
    }
    return this.driver.transaction(async sql => {
      const owner = await sql.query(
        'SELECT user_id FROM telegram_links WHERE chat_id=$1 AND sender_id=$2',
        [chatId, senderId],
      );
      if (!owner.rows.length) return 'unlinked';
      const userId = owner.rows[0].user_id;
      await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [userId]);
      if (!(await sql.query('SELECT user_id FROM telegram_links WHERE user_id=$1 AND chat_id=$2 AND sender_id=$3', [userId, chatId, senderId])).rows.length) return 'unlinked';
      if ((await sql.query('SELECT update_id FROM telegram_updates WHERE update_id=$1', [updateId])).rows.length) return 'duplicate';
      const queued = await sql.query("SELECT count(*)::int AS n FROM telegram_inbox WHERE user_id=$1 AND status IN ('pending','processing')", [userId]);
      if (queued.rows[0].n >= 100) throw new HttpError(429, 'Входящая очередь Telegram заполнена.');
      const seen = await sql.query('INSERT INTO telegram_updates(update_id,chat_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING update_id', [updateId, chatId]);
      if (!seen.rows.length) return 'duplicate';
      const inserted = await sql.query(`
        INSERT INTO telegram_inbox(update_id,user_id,chat_id,sender_id,message_text)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING update_id
      `, [updateId, owner.rows[0].user_id, chatId, senderId, message]);
      return inserted.rows.length ? 'accepted' : 'duplicate';
    });
  }
  async pendingTelegramInbound(limit = 20): Promise<Array<{ updateId: number; userId: string; text: string }>> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new HttpError(400, 'Некорректный лимит очереди.');
    const result = await this.driver.query(`
      SELECT i.update_id,i.user_id,i.message_text FROM telegram_inbox i
      JOIN telegram_links l ON l.user_id=i.user_id AND l.chat_id=i.chat_id AND l.sender_id=i.sender_id
      WHERE i.status='pending'
      ORDER BY i.created_at,i.update_id LIMIT $1
    `, [limit]);
    return result.rows.map(row => ({
      updateId: Number(row.update_id),
      userId: String(row.user_id),
      text: String(row.message_text),
    }));
  }
  async claimTelegramInbound(userId: string, updateId: number): Promise<boolean> {
    return this.telegramTransaction(userId, async sql => {
      const result = await sql.query(`
        UPDATE telegram_inbox SET status='processing'
        WHERE user_id=$1 AND update_id=$2 AND status='pending'
        AND EXISTS (SELECT 1 FROM telegram_links l WHERE l.user_id=$1
          AND l.chat_id=telegram_inbox.chat_id AND l.sender_id=telegram_inbox.sender_id)
        RETURNING update_id
      `, [userId, updateId]);
      return result.rows.length === 1;
    });
  }
  async completeTelegramInbound(userId: string, updateId: number, responseText: string): Promise<string> {
    if (!responseText.trim() || responseText.length > 100000) throw new HttpError(400, 'Некорректный ответ ИИ.');
    return this.telegramTransaction(userId, async sql => {
      const claimed = await sql.query(
        "SELECT chat_id FROM telegram_inbox WHERE user_id=$1 AND update_id=$2 AND status='processing' FOR UPDATE",
        [userId, updateId],
      );
      if (!claimed.rows.length) throw new HttpError(409, 'Telegram был отвязан или входящее сообщение не находится в обработке.');
      const linked = await sql.query(
        'SELECT chat_id FROM telegram_links WHERE user_id=$1 AND chat_id=$2',
        [userId, claimed.rows[0].chat_id],
      );
      if (!linked.rows.length) throw new HttpError(409, 'Telegram был отвязан.');
      const id = randomUUID();
      await sql.query(
        'INSERT INTO telegram_outbox(id,user_id,chat_id,text) VALUES ($1,$2,$3,$4)',
        [id, userId, claimed.rows[0].chat_id, responseText],
      );
      await sql.query(
        "UPDATE telegram_inbox SET status='completed' WHERE user_id=$1 AND update_id=$2",
        [userId, updateId],
      );
      return id;
    });
  }
  async telegramInbound(userId: string, updateId: number) {
    const result = await this.driver.query(
      'SELECT update_id,message_text,status FROM telegram_inbox WHERE user_id=$1 AND update_id=$2',
      [userId, updateId],
    );
    return result.rows[0] as { update_id: string; message_text: string; status: string } | undefined;
  }
  async telegramOwner(chatId: string, senderId: string): Promise<string | undefined> {
    const result = await this.driver.query(
      'SELECT user_id FROM telegram_links WHERE chat_id=$1 AND sender_id=$2',
      [chatId, senderId],
    );
    return result.rows[0]?.user_id as string | undefined;
  }
  async acceptTelegramUpdate(updateId: number, chatId: string): Promise<boolean> {
    if (!Number.isSafeInteger(updateId) || updateId < 0) return false;
    const result = await this.driver.query(
      'INSERT INTO telegram_updates(update_id,chat_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING update_id',
      [updateId, chatId],
    );
    return result.rows.length === 1;
  }
  async queueTelegramReply(userId: string, text: string): Promise<string> {
    if (!text.trim() || text.length > 100000) throw new HttpError(400, 'Недопустимая длина ответа Telegram.');
    const id = randomUUID();
    const result = await this.driver.query(`
      INSERT INTO telegram_outbox(id,user_id,chat_id,text)
      SELECT $1,user_id,chat_id,$3 FROM telegram_links WHERE user_id=$2
      RETURNING id
    `, [id, userId, text]);
    if (!result.rows.length) throw new HttpError(404, 'Telegram не привязан.');
    return id;
  }
  async pendingTelegramOutbox(limit = 20): Promise<Array<{ userId: string; messageId: string }>> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new HttpError(400, 'Некорректный лимит исходящей очереди.');
    const result = await this.driver.query(`
      SELECT o.user_id,o.id FROM telegram_outbox o
      JOIN telegram_links l ON l.user_id=o.user_id AND l.chat_id=o.chat_id
      WHERE o.status='pending'
      ORDER BY o.created_at,o.id LIMIT $1
    `, [limit]);
    return result.rows.map(row => ({ userId: String(row.user_id), messageId: String(row.id) }));
  }
  async telegramOutbox(userId: string, id: string) {
    const result = await this.driver.query(
      'SELECT id,chat_id,text,next_chunk,status FROM telegram_outbox WHERE user_id=$1 AND id=$2',
      [userId, id],
    );
    return result.rows[0] as { id: string; chat_id: string; text: string; next_chunk: number; status: string } | undefined;
  }
  async claimTelegramOutbox(userId: string, id: string): Promise<boolean> {
    const result = await this.driver.query(`
      UPDATE telegram_outbox SET status='sending',updated_at=now()
      WHERE user_id=$1 AND id=$2 AND status='pending'
      AND EXISTS (SELECT 1 FROM telegram_links l WHERE l.user_id=$1 AND l.chat_id=telegram_outbox.chat_id)
      RETURNING id
    `, [userId, id]);
    return result.rows.length === 1;
  }
  async advanceTelegramOutbox(userId: string, id: string, nextChunk: number, complete: boolean): Promise<boolean> {
    if (!Number.isSafeInteger(nextChunk) || nextChunk < 1) return false;
    const result = await this.driver.query(`
      UPDATE telegram_outbox SET next_chunk=$3,status=$4,updated_at=now()
      WHERE user_id=$1 AND id=$2 AND status='sending' AND next_chunk=$3-1
      RETURNING id
    `, [userId, id, nextChunk, complete ? 'sent' : 'sending']);
    return result.rows.length === 1;
  }
  async quarantineStaleTelegramSends(olderThanMs = 300000): Promise<number> {
    if (!Number.isSafeInteger(olderThanMs) || olderThanMs < 60000 || olderThanMs > 86400000) {
      throw new HttpError(400, 'Некорректное время ожидания отправки.');
    }
    const result = await this.driver.query(`
      UPDATE telegram_outbox SET status='uncertain',updated_at=now()
      WHERE status='sending' AND updated_at < now() - ($1::bigint * interval '1 millisecond')
      RETURNING id
    `, [olderThanMs]);
    return result.rows.length;
  }
  async markTelegramOutboxUncertain(userId: string, id: string): Promise<void> {
    await this.driver.query(
      "UPDATE telegram_outbox SET status='uncertain',updated_at=now() WHERE user_id=$1 AND id=$2 AND status='sending'",
      [userId, id],
    );
  }
  async close() { await this.driver.close(); }
}

