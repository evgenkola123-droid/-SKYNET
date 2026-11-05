import test from 'node:test';
import assert from 'node:assert/strict';
import { sendTelegramText, splitTelegramText, deliverTelegramChunks } from '../artifacts/api-server/src/telegram-delivery';

const token = '123456:abcdefghijklmnopqrstuvwxyz123456';
test('Telegram delivery sends only intended chat and text with no formatting', async () => {
  let calls = 0;
  const result = await sendTelegramText(token, '123456', 'Hello <b>world</b>', async (url, init) => {
    calls++;
    assert.equal(url, 'https://api.telegram.org/bot' + token + '/sendMessage');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(String(init.body)), { chat_id: '123456', text: 'Hello <b>world</b>', disable_web_page_preview: true });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), { status: 200 });
  });
  assert.deepEqual(result, { ok: true, messageId: 42 });
  assert.equal(calls, 1);
});
test('Telegram delivery rejects invalid inputs without any network calls', async () => {
  let calls = 0;
  const transport = async () => { calls++; throw new Error('must not call'); };
  assert.equal((await sendTelegramText('bad', '123', 'hello', transport)).ok, false);
  assert.equal((await sendTelegramText(token, 'abc', 'hello', transport)).ok, false);
  assert.equal((await sendTelegramText(token, '123', ' ', transport)).ok, false);
  assert.equal((await sendTelegramText(token, '123', 'x'.repeat(4097), transport)).ok, false);
  assert.equal(calls, 0);
});
test('Telegram delivery distinguishes retryable and permanent errors', async () => {
  const respond = (status: number) => async () => new Response('{}', { status });
  assert.deepEqual(await sendTelegramText(token, '123', 'hello', respond(429)), { ok: false, retryable: true, status: 429, reason: 'telegram-http-error' });
  assert.deepEqual(await sendTelegramText(token, '123', 'hello', respond(503)), { ok: false, retryable: true, status: 503, reason: 'telegram-http-error' });
  assert.deepEqual(await sendTelegramText(token, '123', 'hello', respond(403)), { ok: false, retryable: false, status: 403, reason: 'telegram-http-error' });
  assert.equal((await sendTelegramText(token, '123', 'hello', async () => new Response('{}'))).ok, false);
  assert.deepEqual(await sendTelegramText(token, '123', 'hello', async () => { throw new Error('offline'); }), { ok: false, retryable: true, status: 0, reason: 'network-error' });
});

test('Telegram long replies are split without losing Unicode characters', () => {
  const input = 'Привет 👋'.repeat(1200);
  const chunks = splitTelegramText(input);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => Array.from(chunk).length <= 4096));
  assert.equal(chunks.join(''), input);
  assert.deepEqual(splitTelegramText(''), []);
  assert.deepEqual(splitTelegramText('абв', 2), ['аб', 'в']);
  assert.throws(() => splitTelegramText('test', 4097));
});

test('Telegram multi-part delivery stops on failure and reports delivered chunks', async () => {
  const long = 'А'.repeat(4096) + 'Б'.repeat(30);
  const sent: string[] = [];
  const transport = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push(body.text);
    if (sent.length === 2) return new Response('{}', { status: 503 });
    return new Response(JSON.stringify({ ok: true, result: { message_id: sent.length } }), { status: 200 });
  };
  const result = await deliverTelegramChunks(token, '123456', long, transport);
  assert.equal(result.ok, false);
  assert.equal(result.delivered, 1);
  assert.deepEqual(result.messageIds, [1]);
  assert.deepEqual(sent, ['А'.repeat(4096), 'Б'.repeat(30)]);
});
test('Telegram delivery never sends after cancellation and handles empty text', async () => {
  let calls = 0;
  const transport = async () => { calls++; return new Response('{}'); };
  const controller = new AbortController();
  controller.abort();
  const cancelled = await deliverTelegramChunks(token, '123456', 'hello', transport, controller.signal);
  assert.equal(cancelled.ok, false);
  assert.equal(calls, 0);
  assert.deepEqual(await deliverTelegramChunks(token, '123456', '', transport), { ok: true, delivered: 0, messageIds: [] });
});

test('Telegram Unicode splitting never exceeds sendMessage length for emoji', async () => {
  const input = '🙂'.repeat(3000) + 'конец';
  const chunks = splitTelegramText(input);
  assert.equal(chunks.join(''), input);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => chunk.length <= 4096 && chunk.length > 0));
  const sent: string[] = [];
  const result = await deliverTelegramChunks(token, '123456', input, async (_url, init) => {
    const body = JSON.parse(String(init.body));
    sent.push(body.text);
    return new Response(JSON.stringify({ ok: true, result: { message_id: sent.length } }), { status: 200 });
  });
  assert.equal(result.ok, true);
  assert.deepEqual(sent, chunks);
});
