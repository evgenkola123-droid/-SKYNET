import express, { type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { existsSync } from 'node:fs';
import type { Config } from './config';
import { providerAuthorization } from './ai-test-permit';
import { createAuth } from './auth';
import { Store } from './store';
import { Database, LegacyBackend, HttpError, postgresDriver, type Control } from './db/database';
import { register, login, sessionToken, sessionCookie, csrfFor, validCsrf, digest } from './account-auth';
import { publicModels, ZaiProvider } from './zai-provider';
import { SkynetCore } from '../../skynet/src/core/skynet-core';
import { runAgentReview } from '../../skynet/src/core/agent-workflow';
import { parseTelegramTextUpdate, validTelegramWebhookSecret } from './telegram-webhook';
import { ProviderManager } from '../../skynet/src/core/provider-manager';
import { toolManager } from '../../skynet/src/core/tool-manager';
import { agents, type ChatMessage, type MemoryEntry, type WorkspaceState } from '../../skynet/src/data/skynet';
import type { CoreResponse, CoreTraceEntry } from '../../skynet/src/core/types';

export function text(value: unknown, name: string, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new HttpError(400, name + ': заполните поле, максимум ' + max + ' символов.');
  return value.trim();
}
function checkTimezone(value: unknown) {
  const zone = text(value, 'Часовой пояс', 80);
  try { new Intl.DateTimeFormat('ru-RU', { timeZone: zone }).format(); } catch { throw new HttpError(400, 'Неизвестный часовой пояс.'); }
  return zone;
}
export function owned<T extends { id: string }>(items: T[], id: unknown): T {
  const item = items.find(x => x.id === id);
  if (!item) throw new HttpError(404, 'Ресурс не найден.');
  return item;
}
function expireLeases(state: WorkspaceState, control: Control) {
  for (const lease of control.leases.filter(x => x.expiresAt <= Date.now())) {
    const message = state.conversations.find(c => c.id === lease.conversationId)?.messages.find(m => m.id === lease.answerId);
    if (message?.status === 'pending') { message.status = 'error'; message.text ||= 'Запрос прерван. Отправьте новое сообщение.'; }
  }
  control.leases = control.leases.filter(x => x.expiresAt > Date.now());
}
export function createApp(config: Config, supplied?: Store | Database, fetchImpl: typeof fetch = fetch) {
  const db = config.authMode === 'accounts' ? supplied instanceof Database ? supplied : new Database(postgresDriver(config.databaseUrl)) : undefined;
  if (config.authMode === 'accounts' && supplied instanceof Store) throw new Error('Accounts mode requires PostgreSQL');
  const backend = db || new LegacyBackend(supplied instanceof Store ? supplied : new Store(config.dataDir));
  const app = express();
  app.locals.database = db;
  app.locals.backend = backend;
  app.disable('x-powered-by');
  app.set('trust proxy', config.proxyHops);
  const auth = createAuth(config);
  const loginAttempts = new Map<string, { count: number; expires: number }>();
  const running = new Map<string, Set<AbortController>>();
  const identify = async (req: Request) => {
    if (!db) return auth.authenticated(req.headers.cookie) ? { userId: 'legacy', expires: Date.now() + config.sessionTtlMs, token: '' } : undefined;
    const token = sessionToken(req.headers.cookie);
    if (!token) return undefined;
    const session = await db.session(digest(token));
    return session && { ...session, token };
  };
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    next();
  });
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const origin = req.get('origin');
    if (origin) {
      try {
        const expected = config.publicOrigin || req.protocol + '://' + req.get('host');
        if (new URL(origin).origin !== expected) throw new Error();
      } catch { return void res.status(403).json({ error: 'Запрос с другого сайта запрещён.' }); }
    }
    if (req.get('sec-fetch-site') === 'cross-site') return void res.status(403).json({ error: 'Запрос с другого сайта запрещён.' });
    next();
  });
  app.use(express.json({ limit: '400kb' }));
  // Webhook only persists authenticated updates. Model processing runs separately.
  app.post('/api/integrations/telegram/webhook', async (req, res) => {
    if (!db || !config.telegramWebhookSecret) return void res.status(503).json({ error: 'Telegram не настроен.' });
    if (!validTelegramWebhookSecret(config.telegramWebhookSecret, req.get('x-telegram-bot-api-secret-token'))) return void res.status(403).json({ error: 'Доступ запрещён.' });
    const update = parseTelegramTextUpdate(req.body);
    if (!update) return void res.status(400).json({ error: 'Неподдерживаемое сообщение Telegram.' });
    const match = /^\/start ([A-Za-z0-9_-]{32})$/.exec(update.text);
    if (update.chatId !== update.senderId) return void res.status(403).json({ error: 'Неверный отправитель.' });
    const reply = (text: string) => res.json({ method: 'sendMessage', chat_id: update.chatId, text, link_preview_options: { is_disabled: true } });
    const guidance = 'Для привязки откройте SKYNET → Настройки → Telegram → Получить код привязки → Открыть Telegram. Затем нажмите Старт. ' + (config.publicOrigin || '') + '/settings';
    if (update.text === '/start' || update.text === '/help') return void reply(guidance);
    if (match) {
      const linked = await db.consumeTelegramPairing(match[1], update.chatId, update.senderId, Date.now(), update.updateId);
      if (!linked) return void reply('Код привязки недействителен или истёк. Получите новый код в настройках SKYNET.');
      return void reply('Telegram привязан к вашему аккаунту SKYNET.');
    }
    if (update.text.startsWith('/')) return void reply('Неизвестная команда. ' + guidance);
    const accepted = await db.enqueueTelegramInbound(update.updateId, update.chatId, update.senderId, update.text);
    if (accepted === 'unlinked') return void reply('Telegram пока не привязан. ' + guidance);
    res.json({ ok: true, queued: accepted === 'accepted', duplicate: accepted === 'duplicate' });
  });
  app.get('/api/health', (_req, res) => { res.json({ status: 'ok' }); });
  app.get('/api/ready', async (_req, res) => { if (db) await db.ready(); res.json({ status: 'ready', storage: db ? 'postgresql' : 'legacy-file' }); });
  app.get('/api/session', async (req, res) => {
    const session = await identify(req);
    res.json({ authenticated: !!session, configured: !!db || !!config.password, mode: config.authMode, registrationOpen: !!db && config.registrationOpen, ...(session?.token ? { csrfToken: csrfFor(session.token) } : {}) });
  });
  app.post('/api/register', async (req, res) => {
    if (!db || !config.registrationOpen) throw new HttpError(403, 'Регистрация закрыта.');
    await db.rateLimit('register:' + digest(req.ip || ''), 5, 3600000);
    await register(db, req.body?.username, req.body?.password);
    res.status(201).json({ ok: true });
  });
  app.post('/api/login', async (req, res) => {
    if (db) {
      await db.rateLimit('login-ip:' + digest(req.ip || ''), 30, 900000);
      await db.rateLimit('login-user:' + digest(String(req.body?.username || '').slice(0, 100)), 8, 900000);
      const token = await login(db, config, req.body?.username, req.body?.password);
      res.setHeader('Set-Cookie', sessionCookie(config, token));
      return void res.json({ ok: true });
    }
    if (!config.password) throw new HttpError(503, 'Задайте SKYNET_PASSWORD для входа в личный режим.');
    const ip = req.ip || 'unknown'; const now = Date.now();
    for (const [key, item] of loginAttempts) if (item.expires <= now) loginAttempts.delete(key);
    const attempts = loginAttempts.get(ip) || { count: 0, expires: now + 900000 };
    if (attempts.count >= 8 || loginAttempts.size > 10000) throw new HttpError(429, 'Слишком много попыток. Повторите через 15 минут.');
    attempts.count++; loginAttempts.set(ip, attempts);
    if (!auth.checkPassword(req.body?.password)) throw new HttpError(401, 'Неверный пароль.');
    loginAttempts.delete(ip); res.setHeader('Set-Cookie', auth.cookie()); res.json({ ok: true });
  });
  app.post('/api/logout', async (req, res) => {
    const session = await identify(req);
    if (db && session) {
      if (!validCsrf(session.token, req.get('x-csrf-token'))) throw new HttpError(403, 'Обновите страницу и повторите действие.');
      await db.revokeSession(digest(session.token));
      for (const controller of running.get(session.token) || []) controller.abort();
    }
    res.setHeader('Set-Cookie', db ? sessionCookie(config) : auth.cookie(true)); res.json({ ok: true });
  });
  app.use('/api', async (req, res, next) => {
    const session = await identify(req);
    if (!session) throw new HttpError(401, 'Войдите в SKYNET.');
    if (db && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !validCsrf(session.token, req.get('x-csrf-token'))) throw new HttpError(403, 'Обновите страницу и повторите действие.');
    res.locals.session = session; res.locals.userId = session.userId;
    next();
  });
  const read = (res: Response) => backend.read(res.locals.userId);
  const change = <T,>(res: Response, fn: (s: WorkspaceState, c: Control) => T) => backend.change(res.locals.userId, fn);
  app.get('/api/integrations/telegram/link', async (_req, res) => {
    if (!db) throw new HttpError(503, 'Для Telegram требуется режим accounts и PostgreSQL.');
    const link = await db.telegramLink(res.locals.userId);
    res.json({ linked: !!link, ...(link ? { chatId: link.chat_id } : {}) });
  });
  app.post('/api/integrations/telegram/pairing', async (_req, res) => {
    if (!db || !config.telegramWebhookSecret) throw new HttpError(503, 'Telegram не настроен или режим accounts выключен.');
    await db.rateLimit('telegram-pairing:' + res.locals.userId, 5, 3600000);
    const token = await db.issueTelegramPairing(res.locals.userId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      token,
      expiresInSeconds: 600,
      instruction: 'Отправьте боту команду /start с этим кодом в личном чате.',
      ...(config.telegramBotUsername && { startUrl: `https://t.me/${config.telegramBotUsername}?start=${token}` }),
    });
  });
  app.delete('/api/integrations/telegram/link', async (_req, res) => {
    if (!db) throw new HttpError(503, 'Для Telegram требуется режим accounts и PostgreSQL.');
    await db.unlinkTelegram(res.locals.userId);
    res.json({ ok: true });
  });
  app.get('/api/state', async (_req, res) => { res.json({ ...await read(res), models: publicModels(config), providerConfigured: !!config.apiKey, authMode: config.authMode }); });
  app.get('/api/models', (_req, res) => { res.json(publicModels(config)); });
  app.post('/api/conversations', async (_req, res) => {
    const id = randomUUID(); const time = new Date().toISOString();
    await change(res, s => {
      if (s.conversations.length >= 200) throw new HttpError(409, 'Достигнут лимит 200 разговоров.');
      s.conversations.unshift({ id, title: 'Новый разговор', createdAt: time, updatedAt: time, lastMessage: '', messages: [] });
    });
    res.status(201).json({ id });
  });
  app.get('/api/conversations/:id', async (req, res) => { res.json(owned((await read(res)).conversations, req.params.id)); });
  app.delete('/api/conversations/:id', async (req, res) => {
    await change(res, (s, control) => {
      owned(s.conversations, req.params.id); expireLeases(s, control);
      if (control.leases.some(x => x.conversationId === req.params.id)) throw new HttpError(409, 'Сначала остановите ответ в этом разговоре.');
      s.conversations = s.conversations.filter(x => x.id !== req.params.id);
    }); res.json({ ok: true });
  });
  app.put('/api/settings', async (req, res) => {
    const b = req.body || {}; const model = text(b.model, 'Модель', 100);
    if (model !== 'Auto' && !config.models.includes(model)) throw new HttpError(400, 'Неизвестная модель.');
    if (typeof b.memoryEnabled !== 'boolean') throw new HttpError(400, 'Некорректный параметр памяти.');
    const settings = { name: text(b.name, 'Имя', 100), timezone: checkTimezone(b.timezone), model, memoryEnabled: b.memoryEnabled };
    await change(res, s => { s.settings = settings; }); res.json(settings);
  });
  app.post('/api/memory', async (req, res) => {
    const categories = ['Контекст разговора', 'Пользовательские предпочтения', 'Проекты', 'Факты', 'Системные настройки'];
    const entry: MemoryEntry = { id: randomUUID(), title: text(req.body?.title, 'Название', 200), text: text(req.body?.text, 'Текст', 4000), category: categories.includes(req.body?.category) ? req.body.category : 'Факты', updated: new Date().toISOString() };
    await change(res, s => { if (s.memory.length >= 200) throw new HttpError(409, 'Лимит: 200 записей памяти.'); s.memory.unshift(entry); }); res.status(201).json(entry);
  });
  app.delete('/api/memory/:id', async (req, res) => {
    await change(res, s => { owned(s.memory, req.params.id); s.memory = s.memory.filter(x => x.id !== req.params.id); }); res.json({ ok: true });
  });
  app.post('/api/files', async (req, res) => {
    const name = text(req.body?.name, 'Имя файла', 200);
    if (!/\.(txt|md|csv|json)$/i.test(name)) throw new HttpError(400, 'Поддерживаются TXT, MD, CSV и JSON.');
    text(req.body?.content, 'Содержимое файла', 100000);
    const content: string = req.body.content;
    const file = { id: randomUUID(), name, content, type: name.split('.').pop()!.toUpperCase(), size: Math.ceil(Buffer.byteLength(content) / 1024) + ' КБ', date: new Date().toISOString() };
    await change(res, s => { if (s.files.length >= 50) throw new HttpError(409, 'Лимит: 50 текстовых файлов.'); s.files.unshift(file); }); res.status(201).json(file);
  });
  app.get('/api/files/:id', async (req, res) => { res.json(owned((await read(res)).files, req.params.id)); });
  app.delete('/api/files/:id', async (req, res) => {
    await change(res, s => { owned(s.files, req.params.id); s.files = s.files.filter(x => x.id !== req.params.id); }); res.json({ ok: true });
  });
  app.post('/api/tools/:id', async (req, res) => {
    const tool = toolManager.list().find(x => x.id === req.params.id);
    if (!tool) throw new HttpError(404, 'Инструмент не найден.');
    const input = tool.id === 'time' ? '' : text(req.body?.input, 'Запрос', 16000);
    const result = await tool.execute(input);
    await change(res, s => { s.logs.unshift({ timestamp: new Date().toISOString(), requestId: randomUUID(), stage: 'tool', message: tool.name, metadata: { success: result.success } }); s.logs = s.logs.slice(0, 300); });
    res.json(result);
  });
  app.post('/api/chat', async (req: Request, res: Response) => {
    if (!config.apiKey) throw new HttpError(503, 'Добавьте секрет ZAI_API_KEY и перезапустите приложение.');
    const b = req.body || {}; const conversationId = text(b.conversationId, 'Разговор', 100); const input = text(b.text, 'Сообщение', 16000);
    const requestId = randomUUID(); const answerId = randomUUID();
    const user: ChatMessage = { id: randomUUID(), role: 'user', text: input, time: new Date().toISOString(), status: 'success' };
    const mode = b.mode || 'Обычный';
    if (!['Обычный', 'Анализ', 'Агент'].includes(mode)) throw new HttpError(400, 'Неизвестный режим.');
    if (b.agent && !agents.some(x => x.id === b.agent)) throw new HttpError(400, 'Неизвестный агент.');
    if (b.review !== undefined && typeof b.review !== 'boolean') throw new HttpError(400, 'Некорректный параметр проверки.');
    if (b.review && (mode !== 'Агент' || !b.agent || b.agent === 'reviewer')) throw new HttpError(400, 'Для проверки выберите рабочего агента.');
    const prepared = await change(res, (s, control) => {
      const conversation = owned(s.conversations, conversationId); expireLeases(s, control);
      const model = b.model || s.settings.model;
      if (model !== 'Auto' && !config.models.includes(model)) throw new HttpError(400, 'Неизвестная модель.');
      if (b.fileIds !== undefined && (!Array.isArray(b.fileIds) || b.fileIds.length > 5 || b.fileIds.some((id: unknown) => typeof id !== 'string' || !s.files.some(f => f.id === id)))) throw new HttpError(400, 'Выберите до 5 собственных файлов.');
      if (conversation.messages.length >= 400) throw new HttpError(409, 'Разговор заполнен. Создайте новый чат.');
      if (control.leases.length >= 2 || control.leases.some(x => x.conversationId === conversationId)) throw new HttpError(429, 'Дождитесь завершения текущего ответа.');
      control.calls = control.calls.filter(time => time > Date.now() - 60000);
      if (control.calls.length >= 20) throw new HttpError(429, 'Лимит: 20 запросов в минуту.');
      const history = structuredClone(conversation.messages.filter(x => !x.status || x.status === 'success'));
      const memory = s.settings.memoryEnabled ? structuredClone(s.memory) : [];
      const fileContext = s.files.filter(f => b.fileIds?.includes(f.id)).map(f => f.name + ':\n' + f.content).join('\n\n');
      if (!conversation.messages.length) conversation.title = input.slice(0, 65);
      conversation.messages.push(user, { id: answerId, role: 'assistant', text: '', time: user.time, status: 'pending' });
      conversation.updatedAt = user.time; conversation.lastMessage = input;
      control.calls.push(Date.now()); control.leases.push({ conversationId, requestId, answerId, expiresAt: Date.now() + config.timeoutMs + 30000 });
      return { model, history, memory, fileContext };
    });
    const ownerId = res.locals.userId as string; const session = res.locals.session as { token: string; expires: number };
    const controller = new AbortController();
    if (res.destroyed) controller.abort();
    const set = running.get(session.token) || new Set(); set.add(controller); running.set(session.token, set);
    const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(config.timeoutMs, session.expires - Date.now())));
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' }); res.flushHeaders();
    const send = (event: unknown) => { if (!res.destroyed && !res.writableEnded) res.write('data: ' + JSON.stringify(event) + '\n\n'); };
    send({ type: 'start', user, answerId, requestId });
    const heartbeat = setInterval(() => {
      if (!res.destroyed) res.write(': keepalive\n\n');
      if (db) void db.session(digest(session.token)).then(value => { if (!value) controller.abort(); }).catch(() => controller.abort());
    }, 5000);
    let partial = ''; let result: CoreResponse | undefined; const trace: CoreTraceEntry[] = [];
    try {
      const core = new SkynetCore({ models: publicModels(config), providerManager: new ProviderManager([new ZaiProvider(config, fetchImpl, providerAuthorization(db, config, ownerId))]) });
      for await (const chunk of core.stream({ requestId, conversationId, userMessage: input, selectedModel: prepared.model, selectedMode: mode, selectedAgent: b.agent, conversationHistory: prepared.history, relevantMemory: prepared.memory, availableAgents: agents, availableTools: toolManager.list(), timestamp: user.time, signal: controller.signal, fileContext: prepared.fileContext }, entry => { trace.push(entry); })) {
        if (db && !await db.session(digest(session.token))) { controller.abort(); break; }
        if (chunk.response) result = chunk.response;
        if (!chunk.done) { partial = chunk.text; send({ type: 'delta', text: partial }); }
      }
      if (b.review && result?.status === 'success' && !controller.signal.aborted) {
        const worker = agents.find(agent => agent.id === b.agent)!;
        const reviewer = agents.find(agent => agent.id === 'reviewer')!;
        try {
        const reviewed = await runAgentReview(input, worker, reviewer, async (agent, task) => {
          if (agent.id === worker.id) return partial || result!.responseText;
          const review = await core.process({ requestId: randomUUID(), conversationId, userMessage: task, selectedModel: prepared.model, selectedMode: 'Агент', selectedAgent: 'reviewer', conversationHistory: [], relevantMemory: [], availableAgents: [reviewer], availableTools: [], timestamp: new Date().toISOString(), signal: controller.signal });
          if (review.status !== 'success') throw new Error('Проверяющий агент не завершил работу.');
          return review.responseText;
        }, controller.signal);
        if (db && !await db.session(digest(session.token))) controller.abort();
        if (!controller.signal.aborted) {
          partial = reviewed.draft + '\n\nПроверка:\n' + reviewed.review;
          send({ type: 'delta', text: partial });
        }
        } catch (error) {
          if (!controller.signal.aborted) send({ type: 'review-error', error: 'Проверка не завершена; исходный ответ сохранён.' });
        }
      }
      if (controller.signal.aborted && !res.destroyed) send({ type: 'error', error: 'Запрос остановлен или превышено время ожидания ответа.' });
      else if (result?.status === 'error') send({ type: 'error', error: result.responseText });
      const status = controller.signal.aborted ? 'cancelled' : result?.status === 'success' ? 'success' : 'error';
      const message: ChatMessage = { id: answerId, role: 'assistant', text: partial || result?.responseText || 'Ответ остановлен.', time: new Date().toISOString(), status, model: result?.model || prepared.model };
      await backend.change(ownerId, (s, control) => {
        if (!control.leases.some(x => x.requestId === requestId)) throw new HttpError(409, 'Запрос уже завершён.');
        const c = owned(s.conversations, conversationId);
        c.messages = c.messages.map(m => m.id === answerId ? message : m); c.lastMessage = message.text; c.updatedAt = message.time;
        control.leases = control.leases.filter(x => x.requestId !== requestId);
        s.logs = [...trace, ...s.logs].slice(0, 300);
      });
      send({ type: 'done', message, response: result });
    } catch {
      send({ type: 'error', error: 'Не удалось сохранить результат. Обновите страницу и проверьте состояние сервера.' });
    } finally {
      clearTimeout(timer); clearInterval(heartbeat); controller.abort(); set.delete(controller); if (!set.size) running.delete(session.token); res.end();
    }
  });
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Маршрут не найден.' }); });
  app.use(express.static(config.publicDir, { index: false, maxAge: '1h' }));
  app.get('/{*path}', (_req, res) => {
    const index = path.join(config.publicDir, 'index.html');
    if (!existsSync(index)) return void res.status(503).send('Интерфейс не собран. Выполните pnpm run build:amvera.');
    res.setHeader('Cache-Control', 'no-cache'); res.sendFile(index);
  });
  app.use((error: Error & { type?: string }, _req: Request, res: Response, _next: express.NextFunction) => {
    if (res.headersSent) return void res.end();
    const status = error instanceof HttpError ? error.status : error.type === 'entity.too.large' ? 413 : error instanceof SyntaxError ? 400 : 503;
    res.status(status).json({ error: error instanceof HttpError ? error.message : status === 413 ? 'Запрос слишком большой.' : status === 400 ? 'Некорректный JSON.' : 'Хранилище временно недоступно. Повторите позже.' });
  });
  return app;
}

