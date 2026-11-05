import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase, PASSWORD } from './helpers';
import { register } from '../artifacts/api-server/src/account-auth';
import { processTelegramInbox } from '../artifacts/api-server/src/telegram-inbox';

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
