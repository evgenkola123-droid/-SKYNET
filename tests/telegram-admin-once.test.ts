import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase, PASSWORD, answer } from './helpers';
import { register } from '../artifacts/api-server/src/account-auth';
import { readConfig } from '../artifacts/api-server/src/config';
import { linkedOwnerIds, singleLinkedOwner, parseLinkedTestArgs, testLinkedTelegramOnce } from '../artifacts/api-server/src/telegram-test-once';

const token = '12345:fixture-only-token-abcdefghijklmnopqrstuvwxyz';
const config = () => readConfig({ AUTH_MODE: 'accounts', DATABASE_URL: 'unused', ZAI_API_KEY: 'fixture-only', ZAI_MAX_TOKENS: '512' });

test('Linked admin lookup rejects zero or multiple owners without creating a permit', async t => {
  const db = await testDatabase(t);
  assert.deepEqual(await linkedOwnerIds(db), []);
  await assert.rejects(singleLinkedOwner(db), /Exactly one/);
  for (const [name, chat] of [['lookup-a', '100'], ['lookup-b', '200']]) {
    const owner = await register(db, name, PASSWORD);
    assert.equal(await db.consumeTelegramPairing(await db.issueTelegramPairing(owner), chat, chat), true);
  }
  await assert.rejects(singleLinkedOwner(db), /Exactly one/);
  assert.equal((await db.driver.query('SELECT * FROM ai_test_permit')).rows.length, 0);
});

test('One linked acceptance call records UUID and sends only its own reply; restart cannot refill', async t => {
  const db = await testDatabase(t); const owner = await register(db, 'admin-once-owner', PASSWORD);
  await db.consumeTelegramPairing(await db.issueTelegramPairing(owner), '100', '100');
  const oldReply = await db.queueTelegramReply(owner, 'older pending reply');
  await db.enqueueTelegramInbound(10, '100', '100', 'Скажи привет');
  await db.enqueueTelegramInbound(11, '100', '100', 'Second message must stay pending');
  let aiCalls = 0; let deliveries = 0;
  const transport: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    if (String(url) === 'https://api.z.ai/api/paas/v4/chat/completions') {
      aiCalls++; assert.equal(body.model, 'glm-4.5-flash'); assert.equal(body.max_tokens, 512);
      return answer('Привет от Z.ai');
    }
    assert.equal(String(url), 'https://api.telegram.org/bot' + token + '/sendMessage');
    assert.equal(body.chat_id, '100'); assert.equal(body.text, 'Привет от Z.ai'); deliveries++;
    return Response.json({ ok: true, result: { message_id: 777 } });
  };
  const result = await testLinkedTelegramOnce(db, config(), 'glm-4.5-flash', token, transport);
  assert.equal(result.ownerId, owner); assert.equal(result.completed, true); assert.equal(result.delivered, true);
  assert.match(result.requestId, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  const permit = (await db.driver.query('SELECT used_at,request_id FROM ai_test_permit')).rows[0];
  assert.ok(permit.used_at); assert.equal(permit.request_id, result.requestId);
  assert.equal((await db.telegramOutbox(owner, oldReply))?.status, 'pending');
  assert.equal((await db.telegramInbound(owner, 11))?.status, 'pending');
  await assert.rejects(testLinkedTelegramOnce(db, config(), 'glm-4.5-flash', token, transport), /cannot be refilled/);
  assert.equal(aiCalls, 1); assert.equal(deliveries, 1);
});

test('Empty queue consumes nothing; network failure consumes one attempt and never retries', async t => {
  const db = await testDatabase(t); const owner = await register(db, 'admin-once-failure', PASSWORD);
  await db.consumeTelegramPairing(await db.issueTelegramPairing(owner), '100', '100');
  let calls = 0;
  const transport: typeof fetch = async () => { calls++; throw new Error('fixture network failure'); };
  await assert.rejects(testLinkedTelegramOnce(db, config(), 'glm-4.5-flash', token, transport), /No pending/);
  assert.equal((await db.driver.query('SELECT * FROM ai_test_permit')).rows.length, 0);
  await db.enqueueTelegramInbound(10, '100', '100', 'test');
  await db.enqueueTelegramInbound(11, '100', '100', 'next');
  const result = await testLinkedTelegramOnce(db, config(), 'glm-4.5-flash', token, transport);
  assert.equal(result.completed, false); assert.equal(result.delivered, false);
  assert.equal((await db.telegramInbound(owner, 10))?.status, 'processing');
  await assert.rejects(testLinkedTelegramOnce(db, config(), 'glm-4.5-flash', token, transport), /cannot be refilled/);
  assert.equal(calls, 1);
});

test('Acceptance CLI requires all opt-ins and explicit limit one', () => {
  assert.equal(parseLinkedTestArgs(['--linked','glm-4.5-flash','--apply','--allow-paid-api','--limit=1']), 'glm-4.5-flash');
  for (const args of [[], ['--linked','glm-4.5-flash'], ['--linked','glm-4.5-flash','--apply','--allow-paid-api','--limit=2']]) assert.throws(() => parseLinkedTestArgs(args));
});
