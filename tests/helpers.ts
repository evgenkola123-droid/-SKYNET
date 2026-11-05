import type { TestContext } from 'node:test';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { once } from 'node:events';
import { Database, postgresDriver, type SqlDriver, type Sql } from '../artifacts/api-server/src/db/database';
import { readConfig } from '../artifacts/api-server/src/config';
import { createApp } from '../artifacts/api-server/src/server-app';
import { eventData } from '../artifacts/skynet/src/core/event-stream';

export const PASSWORD = 'test-fixture-password-only';
export async function testDatabase(t: TestContext) {
  let driver: SqlDriver;
  if (process.env.TEST_DATABASE_URL) {
    const base = postgresDriver(process.env.TEST_DATABASE_URL);
    const schema = 'skynet_test_' + randomBytes(10).toString('hex');
    await base.query('CREATE SCHEMA ' + schema);
    const tx = <T,>(fn: (sql: Sql) => Promise<T>) => base.transaction(async sql => { await sql.query('SET LOCAL search_path TO ' + schema); return fn(sql); });
    driver = { query: (sql, values) => tx(client => client.query(sql, values)), transaction: tx, close: async () => { await base.query('DROP SCHEMA ' + schema + ' CASCADE'); await base.close(); } };
  } else {
    const require = createRequire(path.resolve('artifacts/api-server/package.json'));
    const { PGlite } = require('@electric-sql/pglite');
    const pg = new PGlite(); await pg.waitReady;
    const wrap = (connection: any): Sql => ({ query: async (sql, values) => values ? connection.query(sql, values) : (await connection.exec(sql)).at(-1) || { rows: [] } });
    driver = { ...wrap(pg), transaction: fn => pg.transaction((tx: any) => fn(wrap(tx))), close: () => pg.close() };
  }
  const db = new Database(driver); await db.migrate();
  t.after(() => db.close());
  return db;
}
export function answer(text = 'fixture answer') {
  return new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
}
export async function appFixture(t: TestContext, db: Database, upstream: typeof fetch = async () => answer()) {
  const config = readConfig({ AUTH_MODE: 'accounts', DATABASE_URL: 'postgresql://unused/test', REGISTRATION_OPEN: 'true', ZAI_API_KEY: 'fixture-not-a-real-key' });
  const app = createApp(config, db, upstream); const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address() as { port: number }; const base = 'http://127.0.0.1:' + address.port + '/api';
  function client() {
    let cookie = ''; let csrf = '';
    const request = (route: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => fetch(base + route, { method, headers: { Cookie: cookie, 'X-CSRF-Token': csrf, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return {
      request, get cookie() { return cookie; }, get csrf() { return csrf; },
      register: (username: string, password = PASSWORD) => request('/register', 'POST', { username, password }),
      async login(username: string, password = PASSWORD) {
        const response = await request('/login', 'POST', { username, password });
        if (response.ok) { cookie = response.headers.get('set-cookie')!.split(';')[0]; csrf = (await (await request('/session')).json()).csrfToken; }
        return response;
      },
      async conversation() { const r = await request('/conversations', 'POST'); if (!r.ok) throw new Error(await r.text()); return (await r.json()).id as string; },
      async chat(conversationId: string, extra: Record<string, unknown> = {}) {
        const response = await request('/chat', 'POST', { conversationId, text: 'fixture request', ...extra });
        const events: any[] = []; if (response.ok) for await (const data of eventData(response.body!)) events.push(JSON.parse(data));
        return { response, events };
      },
      async state() { const response = await request('/state'); if (!response.ok) throw new Error(await response.text()); return response.json(); },
    };
  }
  return { app, config, base, client };
}
