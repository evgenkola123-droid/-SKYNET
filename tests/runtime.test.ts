import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../artifacts/api-server/src/server-app';
import { readConfig, type Config } from '../artifacts/api-server/src/config';
import { createAuth } from '../artifacts/api-server/src/auth';
import { Store } from '../artifacts/api-server/src/store';
import { TenantStores } from '../artifacts/api-server/src/tenant-stores';
import { AccountRegistry } from '../artifacts/api-server/src/account-registry';
import { eventData } from '../artifacts/skynet/src/core/event-stream';
import { contextManager } from '../artifacts/skynet/src/core/context-manager';

const PASSWORD = 'test-only-password';
const KEY = 'test-only-provider-key';
const chunk = (content: string, finish_reason: string | null = null) => JSON.stringify({ choices: [{ delta: { content }, finish_reason }] });
function streamResponse(text: string, size = 7) {
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({ start(controller) { for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size)); controller.close(); } }), { headers: { 'Content-Type': 'text/event-stream' } });
}
const successfulFetch = async () => streamResponse('data: ' + chunk('Привет, Евген 👋') + '\r\n\r\ndata: ' + chunk('', 'stop') + '\n\ndata: [DONE]\n\n', 1);
async function fixture(t: TestContext, upstream: typeof fetch = successfulFetch, overrides: Partial<Config> = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'skynet-test-'));
  const config = { ...readConfig({ SKYNET_PASSWORD: PASSWORD, ZAI_API_KEY: KEY, DATA_DIR: directory }), ...overrides };
  const store = new Store(directory);
  const server = createApp(config, store, upstream).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(directory, { recursive: true, force: true }); });
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  let cookie = '';
  const request = (route: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => fetch(base + '/api' + route, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const login = async () => { const response = await request('/login', 'POST', { password: PASSWORD }); assert.equal(response.status, 200); cookie = response.headers.get('set-cookie')!.split(';')[0]; return response; };
  const conversation = async () => { const response = await request('/conversations', 'POST'); assert.equal(response.status, 201); return (await response.json()).id as string; };
  const chat = async (id: string, text = 'Привет', additional: Record<string, unknown> = {}) => {
    const response = await request('/chat', 'POST', { conversationId: id, text, model: 'Auto', mode: 'Обычный', ...additional });
    assert.equal(response.status, 200); const events: any[] = [];
    for await (const data of eventData(response.body!)) events.push(JSON.parse(data));
    return events;
  };
  return { config, store, directory, request, login, conversation, chat, base };
}

test('password auth fails closed, protects data, rejects cross-site writes and invalidates on password change', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/state')).status, 401);
  assert.equal((await f.request('/session')).status, 200);
  assert.equal((await f.request('/login', 'POST', { password: 'wrong' })).status, 401);
  const login = await f.login(); const cookie = login.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/);
  assert.equal(createAuth(f.config).authenticated(cookie), true);
  assert.equal(createAuth({ ...f.config, password: 'different-password' }).authenticated(cookie), false);
  assert.equal(createAuth({ ...f.config, password: '' }).authenticated(cookie), false);
  const state = await (await f.request('/state')).text(); assert.ok(!state.includes(KEY)); assert.ok(!state.includes(PASSWORD));
  assert.equal((await f.request('/conversations', 'POST', {}, { Origin: 'https://other.example' })).status, 403);
  assert.equal((await f.request('/logout', 'POST')).headers.get('set-cookie')!.includes('Max-Age=0'), true);
});

test('chat streams split UTF-8, sends history, selected files and memory, persists after restart', async t => {
  const payloads: any[] = [];
  const upstream: typeof fetch = async (url, init) => {
    assert.equal(String(url), 'https://api.z.ai/api/paas/v4/chat/completions');
    assert.equal((init!.headers as Record<string, string>).Authorization, 'Bearer ' + KEY);
    payloads.push(JSON.parse(init!.body as string)); return successfulFetch();
  };
  const f = await fixture(t, upstream, { model: 'glm-4.7', models: ['glm-4.5-flash', 'glm-4.7'] }); await f.login();
  const id = await f.conversation();
  const file = await (await f.request('/files', 'POST', { name: 'project.md', content: '  SKYNET project details\n' })).json();
  assert.equal(file.content, '  SKYNET project details\n');
  await f.request('/memory', 'POST', { title: 'SKYNET', text: 'Пользователь строит личного помощника.', category: 'Проекты' });
  const events = await f.chat(id, 'Расскажи про SKYNET', { fileIds: [file.id], mode: 'Анализ' });
  assert.equal(events.at(-1).type, 'done'); assert.equal(events.at(-1).message.text, 'Привет, Евген 👋'); assert.equal(events.at(-1).message.status, 'success');
  assert.ok(events.some(e => e.type === 'delta'));
  assert.equal(payloads[0].model, 'glm-4.7'); assert.equal(payloads[0].thinking.type, 'enabled');
  assert.match(JSON.stringify(payloads[0].messages), /SKYNET project details/); assert.match(JSON.stringify(payloads[0].messages), /Пользователь строит/);
  assert.deepEqual(payloads[0].messages.at(-1), { role: 'user', content: 'Расскажи про SKYNET' });
  await f.chat(id, 'Продолжи');
  assert.ok(payloads[1].messages.some((m: any) => m.role === 'assistant' && m.content === 'Привет, Евген 👋'));
  assert.equal(payloads[1].messages.filter((m: any) => m.content === 'Продолжи').length, 1);
  const persisted = new Store(f.directory).read(); assert.equal(persisted.conversations[0].messages.length, 4); assert.equal(persisted.memory.length, 1); assert.ok(persisted.logs.length > 0);
  assert.ok(!readFileSync(path.join(f.directory, 'skynet.json'), 'utf8').includes(KEY));
});

test('provider errors are visible and saved without raw upstream details or demo fallback', async t => {
  const f = await fixture(t, async () => Response.json({ error: { code: 1113, message: 'private upstream diagnostic ' + KEY } }, { status: 402 })); await f.login();
  const events = await f.chat(await f.conversation());
  assert.match(events.find(e => e.type === 'error').error, /недостаточно баланса/);
  assert.equal(events.at(-1).message.status, 'error');
  assert.ok(!JSON.stringify(events).includes(KEY)); assert.ok(!JSON.stringify(events).includes('Demo'));
  assert.equal(f.store.read().conversations[0].messages[1].status, 'error');
});

test('missing API key and invalid inputs fail before adding a user message', async t => {
  const f = await fixture(t, successfulFetch, { apiKey: '' }); await f.login(); const id = await f.conversation();
  assert.equal((await f.request('/chat', 'POST', { conversationId: id, text: 'Привет' })).status, 503);
  assert.equal(f.store.read().conversations[0].messages.length, 0);
  assert.equal((await f.request('/files', 'POST', { name: 'unsafe.pdf', content: 'binary' })).status, 400);
  assert.equal((await f.request('/settings', 'PUT', { name: 'Евген', timezone: 'not/a/timezone', model: 'Auto', memoryEnabled: true })).status, 400);
  const result = await (await f.request('/tools/calculator', 'POST', { input: '(12 + 8) * 3 / 2' })).json();
  assert.deepEqual(result, { toolId: 'calculator', output: 'Результат: 30', success: true });
  const division = await (await f.request('/tools/calculator', 'POST', { input: '1 / 0' })).json(); assert.equal(division.success, false);
});

test('partial response survives a disconnected upstream and is not marked successful', async t => {
  const f = await fixture(t, async () => streamResponse('data: ' + chunk('Частичный ответ') + '\n\n')); await f.login();
  const events = await f.chat(await f.conversation());
  assert.equal(events.at(-1).message.text, 'Частичный ответ'); assert.equal(events.at(-1).message.status, 'error');
  assert.match(events.find(e => e.type === 'error').error, /прервалось/);
});

test('timeout aborts the upstream and releases the conversation lock', async t => {
  let aborted = 0;
  const f = await fixture(t, async (_url, init) => new Promise((_resolve, reject) => { init!.signal!.addEventListener('abort', () => { aborted++; reject(new Error('aborted')); }, { once: true }); }), { timeoutMs: 25 });
  await f.login(); const id = await f.conversation();
  const first = await f.chat(id); assert.equal(first.at(-1).message.status, 'cancelled');
  assert.match(first.find(e => e.type === 'error').error, /время ожидания/);
  await f.chat(id); assert.equal(aborted, 2);
});

test('client cancellation aborts generation and saves the received partial answer', async t => {
  let notifyAbort!: () => void; const aborted = new Promise<void>(resolve => { notifyAbort = resolve; });
  const f = await fixture(t, async (_url, init) => new Response(new ReadableStream({ start(controller) {
    controller.enqueue(new TextEncoder().encode('data: ' + chunk('Полученная часть') + '\n\n'));
    init!.signal!.addEventListener('abort', () => { controller.error(new Error('aborted')); notifyAbort(); }, { once: true });
  } }), { headers: { 'Content-Type': 'text/event-stream' } }));
  const login = await f.login(); const id = await f.conversation(); const controller = new AbortController();
  const response = await fetch(f.base + '/api/chat', { method: 'POST', signal: controller.signal, headers: { Cookie: login.headers.get('set-cookie')!.split(';')[0], 'Content-Type': 'application/json' }, body: JSON.stringify({ conversationId: id, text: 'Начни' }) });
  for await (const data of eventData(response.body!)) { if (JSON.parse(data).type === 'delta') { controller.abort(); break; } }
  await Promise.race([aborted, delay(1000).then(() => { throw new Error('upstream was not cancelled'); })]);
  await delay(20);
  const message = f.store.read().conversations[0].messages.at(-1)!;
  assert.equal(message.text, 'Полученная часть'); assert.equal(message.status, 'cancelled');
});

test('context truncation preserves the latest user message, and corrupt storage is never overwritten', () => {
  const built = contextManager.build({ systemInstructions: 'SYSTEM', history: [{ id: 'old', role: 'user', text: 'x'.repeat(60000) }], memory: [], userMessage: 'LATEST', mode: 'Обычный', model: 'model', agent: { agent: null, task: '', reason: '', steps: [] }, tools: [], fileContext: 'f'.repeat(50000) });
  assert.equal(built.messages[0].content.includes('SYSTEM'), true); assert.equal(built.messages.at(-1)!.content, 'LATEST'); assert.equal(built.truncated, true); assert.ok(built.text.length < 48000);
  const directory = mkdtempSync(path.join(tmpdir(), 'skynet-corrupt-')); const file = path.join(directory, 'skynet.json');
  try { writeFileSync(file, '{broken'); assert.throws(() => new Store(directory)); assert.equal(readFileSync(file, 'utf8'), '{broken'); } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('Auto routing selects economy and advanced Z.ai models in real HTTP chat flow', async t => {
  const selected: string[] = [];
  const upstream: typeof fetch = async (_url, init) => {
    selected.push(JSON.parse(init!.body as string).model);
    return successfulFetch();
  };
  const f = await fixture(t, upstream, { model: 'glm-4.5-flash', models: ['glm-4.5-flash', 'glm-4.7'] });
  await f.login();
  const id = await f.conversation();
  assert.equal((await f.chat(id, 'Переведи слово привет')).at(-1).message.status, 'success');
  assert.equal((await f.chat(id, 'Проверь безопасность приложения')).at(-1).message.status, 'success');
  assert.deepEqual(selected, ['glm-4.5-flash', 'glm-4.7']);
});

test('session validation rejects malformed and oversized tokens', async t => {
  const f = await fixture(t);
  const auth = createAuth(f.config);
  assert.equal(auth.authenticated('skynet_session=' + 'x'.repeat(100000) + '.' + 'a'.repeat(64)), false);
  assert.equal(auth.authenticated('skynet_session=invalid!.signature'), false);
  assert.equal(auth.authenticated('skynet_session='), false);
  const login = await f.login();
  assert.equal(auth.authenticated(login.headers.get('set-cookie')!), true);
});

test('tenant stores isolate conversations and persist separately', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'skynet-tenants-'));
  try {
    const tenants = new TenantStores(directory);
    const alice = tenants.forUser('alice');
    const bob = tenants.forUser('bob');
    alice.update(state => { state.settings.name = 'Alice'; });
    bob.update(state => { state.settings.name = 'Bob'; });
    assert.equal(alice.read().settings.name, 'Alice');
    assert.equal(bob.read().settings.name, 'Bob');
    assert.equal(tenants.forUser('alice'), alice);
    const reopened = new TenantStores(directory);
    assert.equal(reopened.forUser('alice').read().settings.name, 'Alice');
    assert.equal(reopened.forUser('bob').read().settings.name, 'Bob');
    for (const invalid of ['', '../alice', 'a/b', '.', '..', 'a'.repeat(65)]) {
      assert.throws(() => tenants.forUser(invalid), /Некорректный идентификатор/);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('account registry hashes passwords, persists identities and rejects duplicate users', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'skynet-accounts-'));
  try {
    const registry = new AccountRegistry(directory);
    const alice = registry.create('alice', 'long-password-alice');
    const bob = registry.create('bob', 'long-password-bob');
    assert.notEqual(alice, bob);
    assert.equal(registry.verify('alice', 'long-password-alice'), alice);
    assert.equal(registry.verify('alice', 'incorrect-password'), undefined);
    assert.equal(registry.verify('bob', 'long-password-bob'), bob);
    assert.equal(registry.verify('missing', 'long-password-alice'), undefined);
    assert.throws(() => registry.create('alice', 'another-long-password'), /занято/);
    assert.throws(() => registry.create('../escape', 'another-long-password'), /Некорректное/);
    assert.throws(() => registry.create('carol', 'short'), /Пароль/);
    const raw = readFileSync(path.join(directory, 'accounts.json'), 'utf8');
    assert.ok(!raw.includes('long-password-alice'));
    assert.ok(!raw.includes('long-password-bob'));
    const reopened = new AccountRegistry(directory);
    assert.equal(reopened.verify('alice', 'long-password-alice'), alice);
    assert.equal(reopened.verify('bob', 'long-password-bob'), bob);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('HTTP agent review runs two model calls and saves reviewed answer', async t => {
  const requests: any[] = [];
  const upstream: typeof fetch = async (_url, init) => {
    const payload = JSON.parse(init!.body as string);
    requests.push(payload);
    const reply = requests.length === 1 ? 'Результат исполнителя' : 'Замечаний нет';
    return streamResponse('data: ' + chunk(reply) + '\n\ndata: ' + chunk('', 'stop') + '\n\ndata: [DONE]\n\n');
  };
  const f = await fixture(t, upstream); await f.login();
  const events = await f.chat(await f.conversation(), 'Проверь код', { mode: 'Агент', agent: 'coding', review: true });
  assert.equal(requests.length, 2);
  assert.match(JSON.stringify(requests[1].messages), /Результат исполнителя/);
  assert.equal(events.at(-1).message.status, 'success');
  assert.match(events.at(-1).message.text, /Замечаний нет/);
  assert.equal(events.at(-1).message.text, ['Результат исполнителя', '', 'Проверка:', 'Замечаний нет'].join(String.fromCharCode(10)));
  assert.equal(f.store.read().conversations[0].messages.length, 2);
});
test('HTTP review validation rejects unsupported modes before persistence', async t => {
  const f = await fixture(t); await f.login();
  const id = await f.conversation();
  assert.equal((await f.request('/chat', 'POST', { conversationId: id, text: 'Задача', review: true, mode: 'Обычный' })).status, 400);
  assert.equal((await f.request('/chat', 'POST', { conversationId: id, text: 'Задача', review: 'yes', mode: 'Агент', agent: 'coding' })).status, 400);
  assert.equal(f.store.read().conversations[0].messages.length, 0);
});
test('HTTP review failure preserves worker result and emits review-error', async t => {
  let calls = 0;
  const upstream: typeof fetch = async () => {
    calls++;
    if (calls === 2) return Response.json({ error: { code: 1113 } }, { status: 402 });
    return streamResponse('data: ' + chunk('Исходный ответ') + '\n\ndata: ' + chunk('', 'stop') + '\n\ndata: [DONE]\n\n');
  };
  const f = await fixture(t, upstream); await f.login();
  const events = await f.chat(await f.conversation(), 'Проверь код', { mode: 'Агент', agent: 'coding', review: true });
  assert.equal(calls, 2);
  assert.ok(events.some(event => event.type === 'review-error'));
  assert.equal(events.at(-1).message.text, 'Исходный ответ');
  assert.equal(events.at(-1).message.status, 'success');
});

test('Telegram webhook ingress fails closed without configuration or account linking', async t => {
  const path = '/integrations/telegram/webhook';
  const secret = 'telegram-secret-at-least-16-characters';
  const body = { update_id: 42, message: { chat: { id: 100, type: 'private' }, from: { id: 200 }, text: 'Привет' } };
  const unconfigured = await fixture(t);
  assert.equal((await unconfigured.request(path, 'POST', body)).status, 503);
  const configured = await fixture(t, successfulFetch, { telegramWebhookSecret: secret });
  assert.equal((await configured.request(path, 'POST', body)).status, 403);
  assert.equal((await configured.request(path, 'POST', body, { 'X-Telegram-Bot-Api-Secret-Token': 'incorrect' })).status, 403);
  const headers = { 'X-Telegram-Bot-Api-Secret-Token': secret };
  assert.equal((await configured.request(path, 'POST', { update_id: 42 }, headers)).status, 400);
  assert.equal((await configured.request(path, 'POST', body, headers)).status, 503);
  assert.equal(configured.store.read().conversations.length, 0);
});
