import test from 'node:test';
import assert from 'node:assert/strict';
import { appFixture, testDatabase } from './helpers';
import { readConfig } from '../artifacts/api-server/src/config';

test('Pairing supplies a private start link only to the configured bot', async t => {
  const db = await testDatabase(t);
  const f = await appFixture(t, db);
  const client = f.client();
  await client.register('pairing-ui');
  await client.login('pairing-ui');
  f.config.telegramWebhookSecret = 'test-webhook-secret';
  const issue = async () => {
    const response = await client.request('/integrations/telegram/pairing', 'POST');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  };
  const manual = await issue();
  assert.equal(manual.startUrl, undefined);
  f.config.telegramBotUsername = 'skynet_ci_bot';
  const link = await issue();
  assert.equal(link.startUrl, 'https://t.me/skynet_ci_bot?start=' + link.token);
  assert.equal(await db.consumeTelegramPairing(manual.token, '123', '123'), false);
  assert.equal(await db.consumeTelegramPairing(link.token, '123', '123'), true);
});

test('Telegram bot address accepts a username, never an arbitrary URL', () => {
  const cfg = (value: string) => readConfig({ TELEGRAM_BOT_USERNAME: value }).telegramBotUsername;
  assert.equal(cfg('@skynet_ci_bot'), 'skynet_ci_bot');
  for (const value of ['evil.example/xbot', 'xbot?start=1', 'a'.repeat(30) + 'bot']) {
    assert.throws(() => cfg(value), /TELEGRAM_BOT_USERNAME/);
  }
});
