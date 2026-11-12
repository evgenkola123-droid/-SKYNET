import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase, appFixture, PASSWORD, answer } from './helpers';
import { register } from '../artifacts/api-server/src/account-auth';
import { Database } from '../artifacts/api-server/src/db/database';
import { issueAiTestPermit, providerAuthorization, parseTelegramAiArgs } from '../artifacts/api-server/src/ai-test-permit';
import { readConfig } from '../artifacts/api-server/src/config';
import { processTelegramAiBatch } from '../artifacts/api-server/src/telegram-ai';

test('Single test permit is owner/model/token scoped, atomic across instances and non-renewable', async t => {
  const db = await testDatabase(t); const owner = await register(db, 'permit-owner', PASSWORD);
  const config = readConfig({ ZAI_REQUIRE_PERMIT:'true', ZAI_MAX_TOKENS:'128' });
  await issueAiTestPermit(db, owner, 'glm-4.7', 128);
  await assert.rejects(providerAuthorization(db, config, '00000000-0000-0000-0000-000000000000')('glm-4.7', 'foreign'));
  await assert.rejects(providerAuthorization(db, config, owner)('glm-4.5-flash', 'wrong-model'));
  await assert.rejects(providerAuthorization(db, { ...config, maxTokens:256 }, owner)('glm-4.7', 'too-large'));
  const results = await Promise.allSettled([
    providerAuthorization(db, config, owner)('glm-4.7', 'one'),
    providerAuthorization(new Database(db.driver), config, owner)('glm-4.7', 'two'),
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  await assert.rejects(issueAiTestPermit(db, owner, 'glm-4.7', 128), /cannot be refilled/);
  await assert.rejects(providerAuthorization(new Database(db.driver), config, owner)('glm-4.7', 'after-restart'));
});
test('One permit covers HTTP reviewer and Telegram together; second network call never occurs', async t => {
  const db = await testDatabase(t); let calls = 0;
  const upstream: typeof fetch = async () => { calls++; return answer('draft'); };
  const fixture = await appFixture(t, db, upstream); fixture.config.aiRequirePermit = true;
  const client = fixture.client(); await client.register('permit-http'); await client.login('permit-http');
  const owner = (await db.account('permit-http'))!.id;
  await issueAiTestPermit(db, owner, 'glm-4.7', fixture.config.maxTokens);
  const result = await client.chat(await client.conversation(), { mode:'Агент', agent:'coding', review:true, model:'glm-4.7' });
  assert.equal(calls, 1); assert.ok(result.events.some(e => e.type === 'review-error'));
  const token = await db.issueTelegramPairing(owner); await db.consumeTelegramPairing(token, '12345', '12345');
  await db.enqueueTelegramInbound(20, '12345', '12345', 'second request');
  await processTelegramAiBatch(db, fixture.config, upstream, 1);
  assert.equal(calls, 1);
});
test('Network failure and timeout consume the sole permit without retry', async t => {
  const db = await testDatabase(t); const owner = await register(db, 'permit-timeout', PASSWORD);
  const token = await db.issueTelegramPairing(owner); await db.consumeTelegramPairing(token, '12345', '12345');
  for (const update of [20,21]) await db.enqueueTelegramInbound(update, '12345', '12345', 'question');
  const config = { ...readConfig({ ZAI_REQUIRE_PERMIT:'true', ZAI_API_KEY:'fixture-only', ZAI_MAX_TOKENS:'128' }), timeoutMs:20 };
  await issueAiTestPermit(db, owner, 'glm-4.5-flash', 128); let calls = 0;
  const transport: typeof fetch = async (_url, init) => { calls++; return new Promise((_resolve, reject) => { const timer = setTimeout(() => reject(new Error('test deadline')), 2000); init!.signal!.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('timeout')); }, { once:true }); }); };
  assert.deepEqual(await processTelegramAiBatch(db, config, transport, 2), { claimed:2, completed:0, failed:2 });
  assert.equal(calls, 1);
  assert.ok((await db.driver.query('SELECT used_at FROM ai_test_permit')).rows[0].used_at);
});
test('Production cannot disable single-call guard; operator CLI requires explicit limit one', () => {
  assert.equal(readConfig({ NODE_ENV:'production', ZAI_REQUIRE_PERMIT:'false' }).aiRequirePermit, true);
  assert.equal(parseTelegramAiArgs(['--apply','--allow-paid-api','--limit=1']), 1);
  for (const args of [[], ['--apply','--allow-paid-api'], ['--apply','--allow-paid-api','--limit=10']]) assert.throws(() => parseTelegramAiArgs(args));
});
