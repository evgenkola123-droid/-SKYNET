import type { Config } from './config';
import { Database, HttpError } from './db/database';

/** A test-only, non-renewable single network attempt across HTTP and all workers. */
export async function issueAiTestPermit(db: Database, userId: string, model: string, maxTokens: number) {
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(model) || !Number.isInteger(maxTokens) || maxTokens < 128 || maxTokens > 8192) throw new Error('Invalid test permit');
  const r = await db.driver.query(`INSERT INTO ai_test_permit(singleton,user_id,model,max_tokens)
    VALUES (true,$1,$2,$3) ON CONFLICT DO NOTHING RETURNING singleton`, [userId, model, maxTokens]);
  if (!r.rows.length) throw new Error('Test permit already exists; it cannot be refilled');
}
export function providerAuthorization(db: Database | undefined, config: Config, userId: string) {
  return async (model: string, requestId: string) => {
    if (!config.aiRequirePermit) return;
    if (!db) throw new HttpError(503, 'Одиночное испытание ИИ требует PostgreSQL.');
    const r = await db.driver.query(`UPDATE ai_test_permit SET used_at=now(),request_id=$4
      WHERE singleton=true AND used_at IS NULL AND user_id=$1 AND model=$2 AND max_tokens >= $3
      RETURNING singleton`, [userId, model, config.maxTokens, requestId]);
    if (!r.rows.length) throw new HttpError(403, 'Разрешение на одиночный вызов ИИ отсутствует или уже использовано.');
    // Never refund on errors/timeouts: the remote provider may have accepted the call.
  };
}
export function parseTelegramAiArgs(args: string[]) {
  if (args.length !== 3 || args[0] !== '--apply' || args[1] !== '--allow-paid-api' || args[2] !== '--limit=1') {
    throw new Error('telegram-ai requires --apply --allow-paid-api --limit=1');
  }
  return 1;
}
