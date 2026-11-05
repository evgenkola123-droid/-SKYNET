import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './helpers';
import { register } from '../artifacts/api-server/src/account-auth';
import { PASSWORD } from './helpers';

test('PostgreSQL Telegram pairing: one-time, expiry, owner isolation and unlink', async t => {
  const db = await testDatabase(t);
  const alice = await register(db, 'telegram-alice', PASSWORD);
  const bob = await register(db, 'telegram-bob', PASSWORD);
  const token = await db.issueTelegramPairing(alice, 1000);
  assert.match(token, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(await db.consumeTelegramPairing('wrong', '100', '200', 1001), false);
  assert.equal(await db.consumeTelegramPairing(token, '100', '200', 1001), true);
  assert.equal(await db.consumeTelegramPairing(token, '101', '201', 1002), false);
  assert.deepEqual(await db.telegramLink(alice), { chat_id: '100', sender_id: '200' });
  assert.equal(await db.telegramLink(bob), undefined);
  const other = await db.issueTelegramPairing(bob, 1000);
  assert.equal(await db.consumeTelegramPairing(other, '100', '999', 1002), false);
  assert.equal(await db.consumeTelegramPairing(other, '101', '201', 1002), true);
  const expired = await db.issueTelegramPairing(alice, 1000);
  assert.equal(await db.consumeTelegramPairing(expired, '102', '202', 601000), false);
  await db.unlinkTelegram(alice);
  assert.equal(await db.telegramLink(alice), undefined);
  assert.deepEqual(await db.telegramLink(bob), { chat_id: '101', sender_id: '201' });
});

test('PostgreSQL Telegram pairing: issuing a new token invalidates the old one', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-rotation', PASSWORD);
  const first = await db.issueTelegramPairing(user, 1000);
  const second = await db.issueTelegramPairing(user, 1001);
  assert.notEqual(first, second);
  assert.equal(await db.consumeTelegramPairing(first, '200', '200', 1002), false);
  assert.equal(await db.consumeTelegramPairing(second, '200', '200', 1002), true);
});

test('Telegram pairing update IDs cannot be replayed against a different owner', async t => {
  const db = await testDatabase(t);
  const alice = await register(db, 'telegram-replay-alice', PASSWORD);
  const bob = await register(db, 'telegram-replay-bob', PASSWORD);
  const first = await db.issueTelegramPairing(alice);
  const second = await db.issueTelegramPairing(bob);
  assert.equal(await db.consumeTelegramPairing(first, '111', '111', Date.now(), 98765), true);
  assert.equal(await db.consumeTelegramPairing(second, '222', '222', Date.now(), 98765), false);
  assert.equal(await db.telegramLink(bob), undefined);
  assert.equal(await db.consumeTelegramPairing(second, '222', '222', Date.now(), 98766), true);
});

test('Telegram outbox is durable, owner-scoped and prevents concurrent claims', async t => {
  const db = await testDatabase(t);
  const alice = await register(db, 'telegram-outbox-alice', PASSWORD);
  const bob = await register(db, 'telegram-outbox-bob', PASSWORD);
  const token = await db.issueTelegramPairing(alice);
  assert.equal(await db.consumeTelegramPairing(token, '123', '123'), true);
  const id = await db.queueTelegramReply(alice, 'Ответ');
  assert.equal(await db.telegramOutbox(bob, id), undefined);
  assert.equal(await db.claimTelegramOutbox(bob, id), false);
  assert.equal(await db.claimTelegramOutbox(alice, id), true);
  assert.equal(await db.claimTelegramOutbox(alice, id), false);
  assert.equal(await db.advanceTelegramOutbox(alice, id, 2, true), false);
  assert.equal(await db.advanceTelegramOutbox(alice, id, 1, true), true);
  assert.equal((await db.telegramOutbox(alice, id))?.status, 'sent');
  assert.equal(await db.claimTelegramOutbox(alice, id), false);
});
test('Telegram outbox can mark ambiguous delivery without unsafe retry', async t => {
  const db = await testDatabase(t);
  const owner = await register(db, 'telegram-outbox-uncertain', PASSWORD);
  const token = await db.issueTelegramPairing(owner);
  assert.equal(await db.consumeTelegramPairing(token, '222', '222'), true);
  const id = await db.queueTelegramReply(owner, 'Ответ');
  assert.equal(await db.claimTelegramOutbox(owner, id), true);
  await db.markTelegramOutboxUncertain(owner, id);
  assert.equal((await db.telegramOutbox(owner, id))?.status, 'uncertain');
  assert.equal(await db.claimTelegramOutbox(owner, id), false);
});

test('Telegram sender resolution is private and update replay is rejected', async t => {
  const db = await testDatabase(t);
  const alice = await register(db, 'telegram-sender-alice', PASSWORD);
  const bob = await register(db, 'telegram-sender-bob', PASSWORD);
  const pairing = await db.issueTelegramPairing(alice);
  assert.equal(await db.consumeTelegramPairing(pairing, '987', '654'), true);
  assert.equal(await db.telegramOwner('987', '654'), alice);
  assert.equal(await db.telegramOwner('987', '987'), undefined);
  assert.equal(await db.telegramOwner('654', '654'), undefined);
  assert.notEqual(await db.telegramOwner('987', '654'), bob);
  assert.equal(await db.acceptTelegramUpdate(900001, '987'), true);
  assert.equal(await db.acceptTelegramUpdate(900001, '987'), false);
  assert.equal(await db.acceptTelegramUpdate(-1, '987'), false);
  await db.unlinkTelegram(alice);
  assert.equal(await db.telegramOwner('987', '654'), undefined);
});

test('Telegram inbound queue persists messages only for verified sender and rejects replay', async t => {
  const db = await testDatabase(t);
  const alice = await register(db, 'telegram-inbox-alice', PASSWORD);
  const bob = await register(db, 'telegram-inbox-bob', PASSWORD);
  const token = await db.issueTelegramPairing(alice);
  assert.equal(await db.consumeTelegramPairing(token, '555', '777'), true);
  assert.equal(await db.enqueueTelegramInbound(901000, '555', 'wrong', 'hello'), 'unlinked');
  assert.equal(await db.enqueueTelegramInbound(901000, '555', '777', 'Привет'), 'accepted');
  assert.equal(await db.enqueueTelegramInbound(901000, '555', '777', 'повтор'), 'duplicate');
  assert.equal((await db.telegramInbound(alice, 901000))?.message_text, 'Привет');
  assert.equal((await db.telegramInbound(alice, 901000))?.status, 'pending');
  assert.equal(await db.telegramInbound(bob, 901000), undefined);
});

test('Telegram inbox completion atomically creates one outgoing reply', async t => {
  const db = await testDatabase(t);
  const alice = await register(db, 'telegram-complete-alice', PASSWORD);
  const pairing = await db.issueTelegramPairing(alice);
  assert.equal(await db.consumeTelegramPairing(pairing, '321', '321'), true);
  assert.equal(await db.enqueueTelegramInbound(99101, '321', '321', 'Вопрос'), 'accepted');
  assert.equal(await db.claimTelegramInbound(alice, 99101), true);
  assert.equal(await db.claimTelegramInbound(alice, 99101), false);
  const outboxId = await db.completeTelegramInbound(alice, 99101, 'Ответ');
  assert.equal((await db.telegramInbound(alice, 99101))?.status, 'completed');
  assert.equal((await db.telegramOutbox(alice, outboxId))?.text, 'Ответ');
  await assert.rejects(db.completeTelegramInbound(alice, 99101, 'Повтор'), /не находится в обработке/);
});
test('Telegram inbox cannot send a reply after the owner unlinks the chat', async t => {
  const db = await testDatabase(t);
  const alice = await register(db, 'telegram-complete-unlinked', PASSWORD);
  const pairing = await db.issueTelegramPairing(alice);
  assert.equal(await db.consumeTelegramPairing(pairing, '444', '444'), true);
  assert.equal(await db.enqueueTelegramInbound(99102, '444', '444', 'Вопрос'), 'accepted');
  assert.equal(await db.claimTelegramInbound(alice, 99102), true);
  await db.unlinkTelegram(alice);
  await assert.rejects(db.completeTelegramInbound(alice, 99102, 'Ответ'), /отвязан/);
  assert.equal((await db.telegramInbound(alice, 99102))?.status, 'processing');
});

test('Unlink cancels pending Telegram deliveries and blocks future claims', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-unlink-pending', PASSWORD);
  const token = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(token, '776', '776'), true);
  const id = await db.queueTelegramReply(user, 'Не отправлять');
  await db.unlinkTelegram(user);
  assert.equal((await db.telegramOutbox(user, id))?.status, 'failed');
  assert.equal(await db.claimTelegramOutbox(user, id), false);
});
test('Unlink parks in-flight Telegram delivery without retrying it', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-unlink-sending', PASSWORD);
  const token = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(token, '777', '777'), true);
  const id = await db.queueTelegramReply(user, 'Не повторять');
  assert.equal(await db.claimTelegramOutbox(user, id), true);
  await db.unlinkTelegram(user);
  assert.equal((await db.telegramOutbox(user, id))?.status, 'uncertain');
  assert.equal(await db.claimTelegramOutbox(user, id), false);
});

test('Stale Telegram sends are quarantined without resending or touching fresh claims', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-stale-outbox', PASSWORD);
  const pairing = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(pairing, '818', '818'), true);
  const stale = await db.queueTelegramReply(user, 'Первый');
  const fresh = await db.queueTelegramReply(user, 'Второй');
  assert.equal(await db.claimTelegramOutbox(user, stale), true);
  assert.equal(await db.claimTelegramOutbox(user, fresh), true);
  await db.driver.query("UPDATE telegram_outbox SET updated_at=now()-interval '2 hours' WHERE id=$1", [stale]);
  assert.equal(await db.quarantineStaleTelegramSends(300000), 1);
  assert.equal((await db.telegramOutbox(user, stale))?.status, 'uncertain');
  assert.equal((await db.telegramOutbox(user, fresh))?.status, 'sending');
  assert.equal(await db.claimTelegramOutbox(user, stale), false);
  assert.equal(await db.quarantineStaleTelegramSends(300000), 0);
  await assert.rejects(db.quarantineStaleTelegramSends(1000), /Некорректное/);
});

test('Telegram AI hourly quota blocks the 21st request for the same account', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-ai-quota', PASSWORD);
  const key = 'telegram-ai:' + user;
  for (let i = 0; i < 20; i++) await db.rateLimit(key, 20, 3600000);
  await assert.rejects(db.rateLimit(key, 20, 3600000), (error: unknown) => {
    assert.equal((error as { status?: number }).status, 429);
    return true;
  });
  const other = await register(db, 'telegram-ai-quota-other', PASSWORD);
  await db.rateLimit('telegram-ai:' + other, 20, 3600000);
});
