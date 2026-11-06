import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase, PASSWORD, answer } from './helpers';
import { register } from '../artifacts/api-server/src/account-auth';
import { processTelegramAiBatch } from '../artifacts/api-server/src/telegram-ai';
import { readConfig } from '../artifacts/api-server/src/config';

async function linked(t: Parameters<typeof testDatabase>[0]) {
  const db = await testDatabase(t);
  const user = await register(db, 'audit-owner', PASSWORD);
  const token = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(token, '12345', '12345', Date.now(), 10), true);
  return { db, user };
}
test('AUDIT: stale inbound selection cannot claim after unlink', async t => {
  const { db, user } = await linked(t);
  await db.enqueueTelegramInbound(11, '12345', '12345', 'old request');
  assert.equal((await db.pendingTelegramInbound()).length, 1);
  await db.unlinkTelegram(user);
  assert.equal(await db.claimTelegramInbound(user, 11), false);
});
test('AUDIT: relinking same chat must not resurrect queued requests', async t => {
  const { db, user } = await linked(t);
  await db.enqueueTelegramInbound(11, '12345', '12345', 'old request');
  await db.unlinkTelegram(user);
  const token = await db.issueTelegramPairing(user);
  await db.consumeTelegramPairing(token, '12345', '12345');
  assert.equal((await db.pendingTelegramInbound()).length, 0);
});
test('AUDIT: pairing and inbox share replay protection', async t => {
  const { db } = await linked(t);
  assert.equal(await db.enqueueTelegramInbound(10, '12345', '12345', 'replayed update'), 'duplicate');
});
test('AUDIT: authenticated Telegram ingress has a bounded pending queue', async t => {
  const { db } = await linked(t);
  for (let i = 0; i < 100; i++) await db.enqueueTelegramInbound(100+i, '12345', '12345', 'pending');
  await assert.rejects(db.enqueueTelegramInbound(200, '12345', '12345', 'overflow'), (e: any) => e.status === 429);
});
test('AUDIT: readiness rejects a missing intermediate migration', async t => {
  const { db } = await linked(t);
  await db.driver.query('DELETE FROM schema_migrations WHERE version=2');
  await assert.rejects(db.ready(), /migrations/);
});
test('AUDIT: Telegram AI supplies a bounded abort signal to the provider', async t => {
  const { db } = await linked(t);
  await db.enqueueTelegramInbound(11, '12345', '12345', 'question');
  let bounded = false;
  const config = readConfig({ AUTH_MODE:'accounts', DATABASE_URL:'postgresql://unused/test', ZAI_API_KEY:'fixture-not-a-key' });
  await processTelegramAiBatch(db, config, async (_url, init) => { bounded = init?.signal instanceof AbortSignal; return answer(); }, 1);
  assert.equal(bounded, true);
});
