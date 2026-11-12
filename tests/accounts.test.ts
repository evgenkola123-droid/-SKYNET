import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Database } from '../artifacts/api-server/src/db/database';
import { importLegacy, rollbackLegacy } from '../artifacts/api-server/src/db/legacy-migration';
import { register, digest } from '../artifacts/api-server/src/account-auth';
import { emptyState } from '../artifacts/api-server/src/store';
import { testDatabase, appFixture, answer, PASSWORD } from './helpers';

test('HTTP accounts: register, unique login, CSRF, revoke, expiry and session continuity across app instances', async t => {
  const db = await testDatabase(t); const f = await appFixture(t, db); const a = f.client();
  assert.equal((await a.register('alice', 'short')).status, 400);
  assert.equal((await a.register('alice')).status, 201);
  assert.equal((await a.register('alice')).status, 409);
  assert.equal((await a.login('alice', 'wrong')).status, 401);
  assert.equal((await a.login('alice')).status, 200);
  assert.equal((await a.request('/conversations', 'POST', {}, { 'X-CSRF-Token': '' })).status, 403);
  assert.equal((await a.request('/conversations', 'POST', {}, { Origin: 'https://attacker.invalid' })).status, 403);
  const id = await a.conversation();
  const reopened = await appFixture(t, new Database(db.driver));
  assert.equal((await fetch(reopened.base + '/conversations/' + id, { headers: { Cookie: a.cookie } })).status, 200);
  assert.equal((await a.request('/logout', 'POST')).status, 200);
  assert.equal((await a.request('/state')).status, 401);
  await a.login('alice');
  await db.driver.query('UPDATE sessions SET expires_at=0');
  assert.equal((await a.request('/state')).status, 401);
  const account = await db.account('alice');
  assert.ok(account && account.password_hash !== PASSWORD);
  assert.equal(JSON.stringify(await db.driver.query('SELECT * FROM accounts')).includes(PASSWORD), false);
});

test('all resources and stream context belong to the authenticated owner; forged userId is ignored', async t => {
  const db = await testDatabase(t); const payloads: string[] = [];
  const f = await appFixture(t, db, async (_url, init) => { payloads.push(String(init?.body)); return answer(); });
  const a = f.client(); const b = f.client();
  await a.register('alice'); await b.register('bob'); await a.login('alice'); await b.login('bob');
  const aid = await a.conversation(); const bid = await b.conversation();
  const file = await (await a.request('/files', 'POST', { name: 'secret.txt', content: 'ALICE PRIVATE' })).json();
  const memory = await (await a.request('/memory', 'POST', { title: 'fixture', text: 'ALICE MEMORY' })).json();
  for (const route of ['/conversations/' + aid, '/files/' + file.id]) assert.equal((await b.request(route)).status, 404);
  for (const route of ['/conversations/' + aid, '/files/' + file.id, '/memory/' + memory.id]) assert.equal((await b.request(route, 'DELETE')).status, 404);
  assert.equal((await b.chat(aid)).response.status, 404);
  assert.equal((await b.chat(bid, { fileIds: [file.id] })).response.status, 400);
  const result = await b.chat(bid, { userId: (await db.account('alice'))!.id });
  assert.equal(result.events.at(-1).message.status, 'success');
  assert.ok(!payloads[0].includes('ALICE'));
  await a.request('/tools/calculator', 'POST', { input: '2+2' });
  const bs = await b.state(); const as = await a.state();
  assert.equal(bs.files.length, 0); assert.equal(bs.memory.length, 0); assert.equal(bs.settings.name, 'bob');
  assert.equal(as.conversations[0].messages.length, 0); assert.ok(!JSON.stringify(bs.logs).includes('Калькулятор'));
  assert.ok(as.logs.some((x: any) => x.stage === 'tool'));
});

test('parallel writes and chat reservations serialize across two server instances', async t => {
  const db = await testDatabase(t); let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const upstream: typeof fetch = async () => { await gate; return answer(); };
  const f = await appFixture(t, db, upstream); const g = await appFixture(t, new Database(db.driver), upstream);
  const a = f.client(); const other = g.client(); await a.register('alice'); await a.login('alice'); await other.login('alice');
  const ids = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? a : other).conversation()));
  assert.equal(new Set(ids).size, 12); assert.equal((await a.state()).conversations.length, 12);
  const first = await a.request('/chat', 'POST', { conversationId: ids[0], text: 'parallel' });
  assert.equal(first.status, 200);
  assert.equal((await other.request('/conversations/' + ids[0], 'DELETE')).status, 409);
  assert.equal((await other.chat(ids[0])).response.status, 429);
  const b = g.client(); await b.register('bob'); await b.login('bob'); const bid = await b.conversation();
  const second = await b.request('/chat', 'POST', { conversationId: bid, text: 'independent' }); assert.equal(second.status, 200);
  release(); await first.text(); await second.text();
  assert.equal((await a.state()).conversations.find((c: any) => c.id === ids[0]).messages.length, 2);
  assert.equal((await b.state()).conversations[0].messages.length, 2);
});

test('login throttling is shared across instances; registration can be disabled', async t => {
  const db = await testDatabase(t); const f = await appFixture(t, db); const g = await appFixture(t, new Database(db.driver));
  const a = f.client(); const b = g.client(); await a.register('alice');
  for (let i = 0; i < 8; i++) assert.equal((await (i % 2 ? a : b).login('alice', 'wrong')).status, 401);
  assert.equal((await b.login('alice')).status, 429);
  f.config.registrationOpen = false;
  assert.equal((await a.register('carol')).status, 403);
});

test('database failure is fail-closed with sanitized errors and no fallback to shared files', async t => {
  const db = await testDatabase(t); const f = await appFixture(t, db); const a = f.client();
  await a.register('alice'); await a.login('alice');
  const failed = new Database({ query: async () => { throw new Error('secret connection string'); }, transaction: async () => { throw new Error('secret database'); }, close: async () => {} });
  const g = await appFixture(t, failed);
  const response = await fetch(g.base + '/state', { headers: { Cookie: a.cookie } });
  assert.equal(response.status, 503); assert.ok(!(await response.text()).includes('secret'));
  await assert.rejects(db.change((await db.account('alice'))!.id, s => { s.settings.name = 'do not save'; throw new Error('rollback'); }));
  assert.equal((await a.state()).settings.name, 'alice');
});

test('legacy migration has dry-run, exact backup, repeat safety, rollback and changed-data guard', async t => {
  const db = await testDatabase(t); const dir = mkdtempSync(path.join(tmpdir(), 'skynet-migrate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const owner = await register(db, 'owner', PASSWORD); const other = await register(db, 'other', PASSWORD);
  const source = path.join(dir, 'skynet.json'); const data = emptyState();
  data.memory.push({ id: 'legacy-memory', title: 'Legacy', text: 'preserve whitespace\n', category: 'Факты', updated: new Date().toISOString() });
  const bytes = JSON.stringify(data, null, 2); writeFileSync(source, bytes);
  const dry = await importLegacy(db, source, owner); assert.equal(dry.status, 'dry-run'); assert.equal(existsSync(dry.backup), false);
  assert.equal((await db.read(owner)).memory.length, 0);
  const applied = await importLegacy(db, source, owner, true); assert.equal(applied.status, 'imported');
  assert.equal(readFileSync(applied.backup, 'utf8'), bytes); assert.equal(readFileSync(source, 'utf8'), bytes);
  assert.deepEqual(await db.read(owner), data);
  assert.equal((await importLegacy(db, source, owner, true)).status, 'already-imported');
  await assert.rejects(importLegacy(db, source, other, true));
  assert.equal(await rollbackLegacy(db, applied.hash, owner), 'rolled-back');
  assert.equal(await rollbackLegacy(db, applied.hash, owner), 'already-rolled-back');
  assert.equal((await db.read(owner)).memory.length, 0);
  writeFileSync(source, bytes + '\n'); const next = await importLegacy(db, source, other, true);
  await db.change(other, s => { s.settings.name = 'new content'; });
  await assert.rejects(rollbackLegacy(db, next.hash, other), /данные изменились/);
  assert.equal((await db.read(other)).settings.name, 'new content');
  writeFileSync(source, '{"conversations": []}');
  await assert.rejects(importLegacy(db, source, owner, true), /Invalid workspace/);
});

test('logout during streaming revokes session and stops subsequent output', async t => {
  const db = await testDatabase(t); let aborted!: () => void; const abortSeen = new Promise<void>(r => { aborted = r; });
  const f = await appFixture(t, db, async (_url, init) => new Response(new ReadableStream({ start(controller) {
    controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ choices: [{ delta: { content: 'partial' } }] }) + '\n\n'));
    init!.signal!.addEventListener('abort', () => { controller.error(new Error('cancelled')); aborted(); }, { once: true });
  } }), { headers: { 'Content-Type': 'text/event-stream' } }));
  const a = f.client(); await a.register('alice'); await a.login('alice'); const id = await a.conversation();
  const response = await a.request('/chat', 'POST', { conversationId: id, text: 'begin' });
  const reader = response.body!.getReader(); await reader.read();
  await a.request('/logout', 'POST'); await abortSeen; await reader.cancel();
  assert.equal((await a.request('/state')).status, 401);
  const token = a.cookie.split('=')[1]; assert.equal(await db.session(digest(token)), undefined);
});

test('Telegram pairing API requires authenticated owner, CSRF and configured webhook secret', async t => {
  const db = await testDatabase(t);
  const f = await appFixture(t, db);
  const alice = f.client(); const bob = f.client();
  assert.equal((await alice.request('/integrations/telegram/link')).status, 401);
  await alice.register('telegram-api-alice'); await bob.register('telegram-api-bob');
  await alice.login('telegram-api-alice'); await bob.login('telegram-api-bob');
  assert.equal((await alice.request('/integrations/telegram/pairing', 'POST')).status, 503);
  f.config.telegramWebhookSecret = 'telegram-secret-at-least-16-characters';
  assert.equal((await alice.request('/integrations/telegram/pairing', 'POST', undefined, { 'X-CSRF-Token': 'invalid' })).status, 403);
  const pairing = await alice.request('/integrations/telegram/pairing', 'POST');
  assert.equal(pairing.status, 200);
  const { token, expiresInSeconds } = await pairing.json();
  assert.match(token, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(expiresInSeconds, 600);
  assert.deepEqual(await (await bob.request('/integrations/telegram/link')).json(), { linked: false });
  assert.equal((await alice.request('/integrations/telegram/link')).status, 200);
  assert.equal((await alice.request('/integrations/telegram/link', 'DELETE')).status, 200);
  assert.equal(await db.consumeTelegramPairing(token, '123', '123'), false);
  assert.deepEqual(await (await alice.request('/integrations/telegram/link')).json(), { linked: false });
});

test('Telegram webhook consumes /start token once without a SKYNET login cookie', async t => {
  const db = await testDatabase(t);
  const f = await appFixture(t, db);
  const alice = f.client();
  await alice.register('telegram-webhook-owner');
  await alice.login('telegram-webhook-owner');
  f.config.telegramWebhookSecret = 'telegram-secret-at-least-16-characters';
  const pairing = await (await alice.request('/integrations/telegram/pairing', 'POST')).json();
  const update = (text: string, from = 12345) => ({ update_id: 10, message: { chat: { id: 12345, type: 'private' }, from: { id: from }, text } });
  const url = f.base + '/integrations/telegram/webhook';
  const send = (body: unknown, secret = f.config.telegramWebhookSecret) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify(body) });
  assert.equal((await send(update('/start ' + pairing.token), 'wrong-secret')).status, 403);
  assert.equal((await send(update('/start ' + pairing.token, 999))).status, 403);
  const unlinked = await send(update('hello'));
  assert.equal(unlinked.status, 200);
  assert.match((await unlinked.json()).text, /Для привязки/);
  assert.equal(await db.telegramOwner('12345', '12345'), undefined);
  assert.equal((await send(update('/start ' + pairing.token))).status, 200);
  const reused = await send(update('/start ' + pairing.token));
  assert.equal(reused.status, 200);
  assert.match((await reused.json()).text, /недействителен или истёк/);
  assert.deepEqual(await (await alice.request('/integrations/telegram/link')).json(), { linked: true, chatId: '12345' });
  assert.equal((await alice.request('/integrations/telegram/link', 'DELETE')).status, 200);
  assert.deepEqual(await (await alice.request('/integrations/telegram/link')).json(), { linked: false });
});

test('Telegram webhook queues verified text, rejects replay and does not process unlinked senders', async t => {
  const db = await testDatabase(t);
  const f = await appFixture(t, db);
  const alice = f.client();
  await alice.register('telegram-webhook-inbox');
  await alice.login('telegram-webhook-inbox');
  f.config.telegramWebhookSecret = 'telegram-secret-at-least-16-characters';
  const pairing = await (await alice.request('/integrations/telegram/pairing', 'POST')).json();
  const send = (id: number, text: string, from = 12345) => fetch(f.base + '/integrations/telegram/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': f.config.telegramWebhookSecret },
    body: JSON.stringify({ update_id: id, message: { chat: { id: 12345, type: 'private' }, from: { id: from }, text } }),
  });
  assert.equal((await send(901, '/start ' + pairing.token)).status, 200);
  assert.equal((await send(902, 'Привет', 999)).status, 403);
  const accepted = await send(902, 'Привет');
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { ok: true, queued: true, duplicate: false });
  const duplicate = await send(902, 'Привет');
  assert.deepEqual(await duplicate.json(), { ok: true, queued: false, duplicate: true });
  const owner = await db.telegramOwner('12345', '12345');
  assert.ok(owner);
  assert.equal((await db.telegramInbound(owner, 902))?.message_text, 'Привет');
  const unknown = await send(903, '/unknown');
  assert.equal(unknown.status, 200);
  assert.match((await unknown.json()).text, /Неизвестная команда/);
  assert.equal((await alice.request('/integrations/telegram/link', 'DELETE')).status, 200);
  const detached = await send(904, 'После отвязки');
  assert.equal(detached.status, 200);
  assert.match((await detached.json()).text, /Для привязки/);
  assert.equal(await db.telegramOwner('12345', '12345'), undefined);
});
