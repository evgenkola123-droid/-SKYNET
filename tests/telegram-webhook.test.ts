import test from 'node:test';
import assert from 'node:assert/strict';
import { validTelegramWebhookSecret, parseTelegramTextUpdate } from '../artifacts/api-server/src/telegram-webhook';

const secret = 'telegram-secret-at-least-16-characters';
const update = { update_id: 42, message: { chat: { id: 100, type: 'private' }, from: { id: 200 }, text: '  Привет  ' } };

test('Telegram webhook secret fails closed and only accepts exact secret', () => {
  assert.equal(validTelegramWebhookSecret(secret, secret), true);
  for (const invalid of ['', 'wrong', secret + 'x', secret.slice(0, -1), null, undefined, 123]) {
    assert.equal(validTelegramWebhookSecret(secret, invalid), false);
  }
  assert.equal(validTelegramWebhookSecret('', secret), false);
  assert.equal(validTelegramWebhookSecret('short', 'short'), false);
});

test('Telegram update parser accepts private text and does not map it to a SKYNET account', () => {
  assert.deepEqual(parseTelegramTextUpdate(update), { updateId: 42, chatId: '100', senderId: '200', text: 'Привет' });
});

test('Telegram update parser rejects groups, non-text, malformed and oversized payloads', () => {
  assert.equal(parseTelegramTextUpdate(null), null);
  assert.equal(parseTelegramTextUpdate({ ...update, update_id: -1 }), null);
  assert.equal(parseTelegramTextUpdate({ ...update, message: { ...update.message, chat: { id: 100, type: 'group' } } }), null);
  assert.equal(parseTelegramTextUpdate({ ...update, message: { ...update.message, text: 'x'.repeat(4001) } }), null);
  assert.equal(parseTelegramTextUpdate({ ...update, message: { ...update.message, text: '' } }), null);
  assert.equal(parseTelegramTextUpdate({ ...update, message: { ...update.message, from: {} } }), null);
});
