import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase, PASSWORD } from './helpers';
import { register } from '../artifacts/api-server/src/account-auth';
import { processTelegramInbox } from '../artifacts/api-server/src/telegram-inbox';
import { processTelegramOutbox } from '../artifacts/api-server/src/telegram-outbox';

test('Telegram inbox processor generates exactly one owner-scoped outgoing reply', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-inbox-worker', PASSWORD);
  const token = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(token, '888', '888'), true);
  assert.equal(await db.enqueueTelegramInbound(991010, '888', '888', 'Вопрос'), 'accepted');
  let calls = 0;
  const responder = async (item: { userId: string; text: string; updateId: number }) => {
    calls++;
    assert.equal(item.userId, user);
    assert.equal(item.text, 'Вопрос');
    return 'Ответ ИИ';
  };
  assert.deepEqual(await processTelegramInbox(db, responder), { claimed: 1, completed: 1, failed: 0 });
  assert.deepEqual(await processTelegramInbox(db, responder), { claimed: 0, completed: 0, failed: 0 });
  assert.equal(calls, 1);
  assert.equal((await db.telegramInbound(user, 991010))?.status, 'completed');
  const rows = await db.driver.query('SELECT text,chat_id FROM telegram_outbox WHERE user_id=$1', [user]);
  assert.equal(rows.rows.length, 1);
  assert.equal(rows.rows[0].text, 'Ответ ИИ');
  assert.equal(rows.rows[0].chat_id, '888');
});
test('Telegram inbox processor isolates failed AI responses and never retries automatically', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-inbox-failure', PASSWORD);
  const token = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(token, '889', '889'), true);
  assert.equal(await db.enqueueTelegramInbound(991011, '889', '889', 'Вопрос'), 'accepted');
  let calls = 0;
  const responder = async () => { calls++; throw new Error('upstream unavailable'); };
  assert.deepEqual(await processTelegramInbox(db, responder), { claimed: 1, completed: 0, failed: 1 });
  assert.deepEqual(await processTelegramInbox(db, responder), { claimed: 0, completed: 0, failed: 0 });
  assert.equal(calls, 1);
  assert.equal((await db.telegramInbound(user, 991011))?.status, 'processing');
});

test('Telegram inbound to response to outgoing transport completes exactly once without external API', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-full-cycle', PASSWORD);
  const pairing = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(pairing, '999', '999'), true);
  assert.equal(await db.enqueueTelegramInbound(991012, '999', '999', 'Привет'), 'accepted');
  const responder = async () => '🙂'.repeat(3000);
  assert.deepEqual(await processTelegramInbox(db, responder), { claimed: 1, completed: 1, failed: 0 });
  const outgoing = await db.driver.query('SELECT id FROM telegram_outbox WHERE user_id=$1', [user]);
  assert.equal(outgoing.rows.length, 1);
  const sent: string[] = [];
  const transport = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.equal(body.chat_id, '999');
    sent.push(body.text);
    return new Response(JSON.stringify({ ok: true, result: { message_id: sent.length } }), { status: 200 });
  };
  const token = '123456:abcdefghijklmnopqrstuvwxyz123456';
  assert.deepEqual(await processTelegramOutbox(db, user, outgoing.rows[0].id, token, transport), { status: 'sent', delivered: 2 });
  assert.equal(sent.join(''), '🙂'.repeat(3000));
  assert.equal(await db.enqueueTelegramInbound(991012, '999', '999', 'Привет'), 'duplicate');
  assert.deepEqual(await processTelegramInbox(db, responder), { claimed: 0, completed: 0, failed: 0 });
  assert.deepEqual(await processTelegramOutbox(db, user, outgoing.rows[0].id, token, transport), { status: 'not-claimed', delivered: 0 });
  assert.equal(sent.length, 2);
});

test('Telegram inbox does not count completion when account unlinks during AI response', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-inbox-unlink-race', PASSWORD);
  const token = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(token, '777', '777'), true);
  assert.equal(await db.enqueueTelegramInbound(991013, '777', '777', 'Question'), 'accepted');
  const responder = async () => {
    await db.unlinkTelegram(user);
    return 'Answer after unlink';
  };
  assert.deepEqual(await processTelegramInbox(db, responder), { claimed: 1, completed: 0, failed: 1 });
  const rows = await db.driver.query('SELECT id FROM telegram_outbox WHERE user_id=$1', [user]);
  assert.equal(rows.rows.length, 0);
});

test('Telegram inbox rejects empty AI answer without creating an outgoing message or retrying', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-inbox-empty-answer', PASSWORD);
  const token = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(token, '778', '778'), true);
  assert.equal(await db.enqueueTelegramInbound(991014, '778', '778', 'Question'), 'accepted');
  let calls = 0;
  const responder = async () => { calls++; return '   '; };
  assert.deepEqual(await processTelegramInbox(db, responder), { claimed: 1, completed: 0, failed: 1 });
  assert.deepEqual(await processTelegramInbox(db, responder), { claimed: 0, completed: 0, failed: 0 });
  assert.equal(calls, 1);
  const rows = await db.driver.query('SELECT id FROM telegram_outbox WHERE user_id=$1', [user]);
  assert.equal(rows.rows.length, 0);
  assert.equal((await db.telegramInbound(user, 991014))?.status, 'processing');
});

test('Concurrent Telegram inbox workers claim each update exactly once', async t => {
  const db = await testDatabase(t);
  const user = await register(db, 'telegram-concurrent-workers', PASSWORD);
  const token = await db.issueTelegramPairing(user);
  assert.equal(await db.consumeTelegramPairing(token, '779', '779'), true);
  assert.equal(await db.enqueueTelegramInbound(991015, '779', '779', 'Concurrent question'), 'accepted');
  let calls = 0;
  const responder = async () => {
    calls++;
    await new Promise(resolve => setTimeout(resolve, 10));
    return 'Only one answer';
  };
  const results = await Promise.all([
    processTelegramInbox(db, responder),
    processTelegramInbox(db, responder),
  ]);
  assert.equal(results.reduce((total, result) => total + result.claimed, 0), 1);
  assert.equal(results.reduce((total, result) => total + result.completed, 0), 1);
  assert.equal(calls, 1);
  const rows = await db.driver.query('SELECT id FROM telegram_outbox WHERE user_id=$1', [user]);
  assert.equal(rows.rows.length, 1);
});
