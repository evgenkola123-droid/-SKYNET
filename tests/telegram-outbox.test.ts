import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase, PASSWORD } from './helpers';
import { register } from '../artifacts/api-server/src/account-auth';
import { processTelegramOutbox, processTelegramOutboxBatch } from '../artifacts/api-server/src/telegram-outbox';

const token = '123456:abcdefghijklmnopqrstuvwxyz123456';
async function fixture(t: Parameters<typeof testDatabase>[0]) {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-outbox-worker', PASSWORD);
  const pairing = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(pairing, '123456', '123456'), true);
  return { db, user };
}
test('Telegram outbox worker sends all chunks and persists completion', async t => {
  const { db, user } = await fixture(t);
  const id = await db.queueTelegramReply(user, 'Т'.repeat(4200));
  let calls = 0;
  const transport = async (_url: string, init: RequestInit) => {
    calls++;
    assert.equal(JSON.parse(String(init.body)).chat_id, '123456');
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls } }));
  };
  assert.deepEqual(await processTelegramOutbox(db, user, id, token, transport), { status: 'sent', delivered: 2 });
  assert.equal((await db.telegramOutbox(user, id))?.next_chunk, 2);
  assert.deepEqual(await processTelegramOutbox(db, user, id, token, transport), { status: 'not-claimed', delivered: 0 });
  assert.equal(calls, 2);
});
test('Telegram outbox worker parks failed delivery and never duplicates it automatically', async t => {
  const { db, user } = await fixture(t);
  const id = await db.queueTelegramReply(user, 'Т'.repeat(4200));
  let calls = 0;
  const transport = async () => {
    calls++;
    if (calls === 2) return new Response('{}', { status: 503 });
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls } }));
  };
  assert.deepEqual(await processTelegramOutbox(db, user, id, token, transport), { status: 'uncertain', delivered: 1 });
  assert.equal((await db.telegramOutbox(user, id))?.next_chunk, 1);
  assert.equal((await db.telegramOutbox(user, id))?.status, 'uncertain');
  assert.deepEqual(await processTelegramOutbox(db, user, id, token, transport), { status: 'not-claimed', delivered: 0 });
  assert.equal(calls, 2);
});

test('Telegram outbox worker stops remaining chunks when user unlinks mid-send', async t => {
  const { db, user } = await fixture(t);
  const id = await db.queueTelegramReply(user, 'Д'.repeat(9000));
  let calls = 0;
  const transport = async () => {
    calls++;
    if (calls === 1) await db.unlinkTelegram(user);
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls } }));
  };
  const result = await processTelegramOutbox(db, user, id, token, transport);
  assert.equal(calls, 1);
  assert.equal(result.status, 'uncertain');
  assert.equal((await db.telegramOutbox(user, id))?.status, 'uncertain');
});

test('Explicit outbox batch sends pending messages once and does not replay them', async t => {
  const { db, user } = await fixture(t);
  await db.queueTelegramReply(user, 'Первый');
  await db.queueTelegramReply(user, 'Второй');
  let calls = 0;
  const transport = async () => {
    calls++;
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls } }));
  };
  assert.deepEqual(await processTelegramOutboxBatch(db, token, transport), { claimed: 2, sent: 2, uncertain: 0 });
  assert.deepEqual(await processTelegramOutboxBatch(db, token, transport), { claimed: 0, sent: 0, uncertain: 0 });
  assert.equal(calls, 2);
  assert.equal((await db.pendingTelegramOutbox()).length, 0);
  await assert.rejects(processTelegramOutboxBatch(db, token, transport, 11), /batch limit/);
});

test('Pending outbox listing excludes unlinked accounts and enforces bounds', async t => {
  const { db, user } = await fixture(t);
  const id = await db.queueTelegramReply(user, 'Не отправлять');
  assert.deepEqual(await db.pendingTelegramOutbox(1), [{ userId: user, messageId: id }]);
  await assert.rejects(db.pendingTelegramOutbox(0), /лимит/);
  await assert.rejects(db.pendingTelegramOutbox(101), /лимит/);
  await db.unlinkTelegram(user);
  assert.deepEqual(await db.pendingTelegramOutbox(), []);
  let calls = 0;
  const transport = async () => { calls++; throw new Error('Should not send'); };
  assert.deepEqual(await processTelegramOutboxBatch(db, token, transport), { claimed: 0, sent: 0, uncertain: 0 });
  assert.equal(calls, 0);
});
