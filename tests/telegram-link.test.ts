import test from 'node:test';
import assert from 'node:assert/strict';
import { TelegramLinkRegistry } from '../artifacts/api-server/src/telegram-link';

test('Telegram pairing is one-time, expires and binds to its issuing owner', () => {
  const registry = new TelegramLinkRegistry();
  const token = registry.issue('user-a', 1000);
  assert.equal(registry.consume('user-b', token, 'chat-1', 'sender-1', 1001), null);
  assert.equal(registry.consume('user-a', 'wrong', 'chat-1', 'sender-1', 1001), null);
  assert.deepEqual(registry.consume('user-a', token, 'chat-1', 'sender-1', 1001), { ownerId: 'user-a', chatId: 'chat-1', senderId: 'sender-1', createdAt: 1001 });
  assert.equal(registry.consume('user-a', token, 'chat-2', 'sender-2', 1002), null);
  assert.equal(registry.get('user-a')?.chatId, 'chat-1');
  assert.equal(registry.unlink('user-a'), true);
  assert.equal(registry.get('user-a'), undefined);
});

test('Telegram pairing rejects expired tokens and cross-account chat takeover', () => {
  const registry = new TelegramLinkRegistry();
  const expired = registry.issue('expired', 1000);
  assert.equal(registry.consume('expired', expired, 'chat-1', 'sender-1', 601000), null);
  const a = registry.issue('a', 1000);
  assert.ok(registry.consume('a', a, 'chat-1', 'sender-1', 1001));
  const b = registry.issue('b', 1000);
  assert.equal(registry.consume('b', b, 'chat-1', 'sender-2', 1002), null);
  assert.ok(registry.consume('b', b, 'chat-2', 'sender-2', 1002));
});
