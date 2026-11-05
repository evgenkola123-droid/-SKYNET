import { readFile, writeFile, open } from 'node:fs/promises';
import { Database, HttpError, validateWorkspace } from './database';
import { emptyState } from '../store';
import { digest } from '../account-auth';

/** Explicit offline operation; never called by the HTTP server or startup. */
export async function importLegacy(db: Database, source: string, ownerId: string, apply = false) {
  const bytes = await readFile(source);
  const data: unknown = JSON.parse(bytes.toString('utf8'));
  validateWorkspace(data);
  const hash = digest(bytes);
  const backup = source + '.backup-' + hash + '.json';
  if (!apply) return { status: 'dry-run', hash, backup, conversations: data.conversations.length };
  try {
    await writeFile(backup, bytes, { flag: 'wx', mode: 0o600 });
    const handle = await open(backup, 'r'); try { await handle.sync(); } finally { await handle.close(); }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    if (digest(await readFile(backup)) !== hash) throw new Error('Backup checksum mismatch');
  }
  const status = await db.driver.transaction(async sql => {
    await sql.query('SELECT pg_advisory_xact_lock(72849102)');
    const previous = (await sql.query('SELECT * FROM legacy_imports WHERE source_hash=$1', [hash])).rows[0];
    if (previous) {
      if (previous.user_id !== ownerId) throw new HttpError(409, 'Источник уже привязан к другому владельцу.');
      return previous.rolled_back ? 'already-rolled-back' : 'already-imported';
    }
    const row = (await sql.query('SELECT revision FROM workspaces WHERE user_id=$1 FOR UPDATE', [ownerId])).rows[0];
    if (!row || Number(row.revision) !== 0) throw new HttpError(409, 'Для импорта нужен новый аккаунт с пустым рабочим пространством.');
    await sql.query('UPDATE workspaces SET data=$2, revision=1, updated_at=now() WHERE user_id=$1', [ownerId, JSON.stringify(data)]);
    await sql.query('INSERT INTO legacy_imports(source_hash,user_id,imported_revision) VALUES ($1,$2,1)', [hash, ownerId]);
    return 'imported';
  });
  return { status, hash, backup, conversations: data.conversations.length };
}
export async function rollbackLegacy(db: Database, sourceHash: string, ownerId: string) {
  return db.driver.transaction(async sql => {
    await sql.query('SELECT pg_advisory_xact_lock(72849102)');
    const migration = (await sql.query('SELECT * FROM legacy_imports WHERE source_hash=$1 AND user_id=$2 FOR UPDATE', [sourceHash, ownerId])).rows[0];
    if (!migration) throw new HttpError(404, 'Миграция не найдена.');
    if (migration.rolled_back) return 'already-rolled-back';
    const row = (await sql.query('SELECT revision FROM workspaces WHERE user_id=$1 FOR UPDATE', [ownerId])).rows[0];
    if (!row || Number(row.revision) !== Number(migration.imported_revision)) throw new HttpError(409, 'После импорта данные изменились. Автоматический откат запрещён.');
    const account = (await sql.query('SELECT username FROM accounts WHERE id=$1', [ownerId])).rows[0];
    const state = emptyState(); state.settings.name = account.username;
    await sql.query('UPDATE workspaces SET data=$2, revision=revision+1, updated_at=now() WHERE user_id=$1', [ownerId, JSON.stringify(state)]);
    await sql.query('UPDATE legacy_imports SET rolled_back=true WHERE source_hash=$1', [sourceHash]);
    return 'rolled-back';
  });
}
