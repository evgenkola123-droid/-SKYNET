import express, { type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { existsSync } from 'node:fs';
import type { Config } from './config';
import { createAuth } from './auth';
import { Store } from './store';
import { publicModels, ZaiProvider } from './zai-provider';
import { SkynetCore } from '../../skynet/src/core/skynet-core';
import { ProviderManager } from '../../skynet/src/core/provider-manager';
import { toolManager } from '../../skynet/src/core/tool-manager';
import { agents, type ChatMessage, type MemoryEntry } from '../../skynet/src/data/skynet';
import type { CoreResponse, CoreTraceEntry } from '../../skynet/src/core/types';

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
function text(value: unknown, name: string, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new HttpError(400, `${name}: заполните поле, максимум ${max} символов.`);
  return value.trim();
}
function checkTimezone(value: unknown) {
  const zone = text(value, 'Часовой пояс', 80);
  try { new Intl.DateTimeFormat('ru-RU', { timeZone: zone }).format(); } catch { throw new HttpError(400, 'Неизвестный часовой пояс.'); }
  return zone;
}
export function createApp(config: Config, store = new Store(config.dataDir), fetchImpl: typeof fetch = fetch) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const auth = createAuth(config);
  const busy = new Set<string>();
  const loginAttempts = new Map<string, { count: number; expires: number }>();
  let calls: number[] = [];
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
      try { if (new URL(origin).host !== req.get('host')) return void res.status(403).json({ error: 'Запрос с другого сайта запрещён.' }); }
      catch { return void res.status(403).json({ error: 'Некорректный Origin.' }); }
    }
    if (req.get('sec-fetch-site') === 'cross-site') return void res.status(403).json({ error: 'Запрос с другого сайта запрещён.' });
    next();
  });
  app.use(express.json({ limit: '400kb' }));
  app.get('/api/health', (_req, res) => { res.json({ status: 'ok' }); });
  app.get('/api/session', (req, res) => { res.json({ authenticated: auth.authenticated(req.headers.cookie), configured: !!config.password }); });
  app.post('/api/login', (req, res) => {
    if (!config.password) return void res.status(503).json({ error: 'В Amvera добавьте секрет SKYNET_PASSWORD (не менее 12 символов) и перезапустите приложение.' });
    const ip = req.ip || 'unknown';
    const now = Date.now();
    for (const [key, item] of loginAttempts) if (item.expires <= now) loginAttempts.delete(key);
    const attempts = loginAttempts.get(ip) || { count: 0, expires: now + 15 * 60_000 };
    if (attempts.count >= 8 || loginAttempts.size > 10000) return void res.status(429).json({ error: 'Слишком много попыток. Повторите через 15 минут.' });
    attempts.count += 1;
    loginAttempts.set(ip, attempts);
    if (!auth.checkPassword(req.body?.password)) return void res.status(401).json({ error: 'Неверный пароль.' });
    loginAttempts.delete(ip);
    res.setHeader('Set-Cookie', auth.cookie());
    res.json({ ok: true });
  });
  app.post('/api/logout', (_req, res) => { res.setHeader('Set-Cookie', auth.cookie(true)); res.json({ ok: true }); });
  app.use('/api', (req, res, next) => {
    if (!auth.authenticated(req.headers.cookie)) return void res.status(401).json({ error: 'Войдите в SKYNET.' });
    next();
  });
  app.get('/api/state', (_req, res) => { res.json({ ...store.read(), models: publicModels(config), providerConfigured: !!config.apiKey }); });
  app.get('/api/models', (_req, res) => { res.json(publicModels(config)); });
  app.post('/api/conversations', (_req, res) => {
    if (store.read().conversations.length >= 200) throw new HttpError(409, 'Достигнут лимит 200 разговоров. Экспортируйте и удалите ненужные.');
    const id = randomUUID();
    const time = new Date().toISOString();
    store.update(s => { s.conversations.unshift({ id, title: 'Новый разговор', createdAt: time, updatedAt: time, lastMessage: '', messages: [] }); });
    res.status(201).json({ id });
  });
  app.delete('/api/conversations/:id', (req, res) => {
    if (busy.has(String(req.params.id))) throw new HttpError(409, 'Сначала остановите ответ в этом разговоре.');
    store.update(s => { s.conversations = s.conversations.filter(x => x.id !== req.params.id); });
    res.json({ ok: true });
  });
  app.put('/api/settings', (req, res) => {
    const b = req.body || {};
    const model = text(b.model, 'Модель', 100);
    if (model !== 'Auto' && !config.models.includes(model)) throw new HttpError(400, 'Неизвестная модель.');
    if (typeof b.memoryEnabled !== 'boolean') throw new HttpError(400, 'Некорректный параметр памяти.');
    const settings = { name: text(b.name, 'Имя', 100), timezone: checkTimezone(b.timezone), model, memoryEnabled: b.memoryEnabled };
    store.update(s => { s.settings = settings; });
    res.json(settings);
  });
  app.post('/api/memory', (req, res) => {
    if (store.read().memory.length >= 200) throw new HttpError(409, 'Лимит: 200 записей памяти.');
    const categories = ['Контекст разговора', 'Пользовательские предпочтения', 'Проекты', 'Факты', 'Системные настройки'];
    const category = categories.includes(req.body?.category) ? req.body.category : 'Факты';
    const entry: MemoryEntry = { id: randomUUID(), title: text(req.body?.title, 'Название', 200), text: text(req.body?.text, 'Текст', 4000), category, updated: new Date().toISOString() };
    store.update(s => { s.memory.unshift(entry); });
    res.status(201).json(entry);
  });
  app.delete('/api/memory/:id', (req, res) => { store.update(s => { s.memory = s.memory.filter(x => x.id !== req.params.id); }); res.json({ ok: true }); });
  app.post('/api/files', (req, res) => {
    if (store.read().files.length >= 50) throw new HttpError(409, 'Лимит: 50 текстовых файлов.');
    const name = text(req.body?.name, 'Имя файла', 200);
    if (!/\.(txt|md|csv|json)$/i.test(name)) throw new HttpError(400, 'Поддерживаются TXT, MD, CSV и JSON.');
    text(req.body?.content, 'Содержимое файла', 100000);
    const content: string = req.body.content;
    const file = { id: randomUUID(), name, content, type: name.split('.').pop()!.toUpperCase(), size: `${Math.ceil(Buffer.byteLength(content) / 1024)} КБ`, date: new Date().toISOString() };
    store.update(s => { s.files.unshift(file); });
    res.status(201).json(file);
  });
  app.delete('/api/files/:id', (req, res) => { store.update(s => { s.files = s.files.filter(x => x.id !== req.params.id); }); res.json({ ok: true }); });
  app.post('/api/tools/:id', async (req, res) => {
    const tool = toolManager.list().find(x => x.id === req.params.id);
    if (!tool) throw new HttpError(404, 'Инструмент не найден.');
    const input = tool.id === 'time' ? '' : text(req.body?.input, 'Запрос', 16000);
    res.json(await tool.execute(input));
  });
  app.post('/api/chat', async (req: Request, res: Response) => {
    if (!config.apiKey) throw new HttpError(503, 'Добавьте секрет ZAI_API_KEY в Amvera и перезапустите приложение.');
    const b = req.body || {};
    const conversationId = text(b.conversationId, 'Разговор', 100);
    const input = text(b.text, 'Сообщение', 16000);
    const state = store.read();
    const conversation = state.conversations.find(x => x.id === conversationId);
    if (!conversation) throw new HttpError(404, 'Разговор не найден.');
    if (conversation.messages.length >= 400) throw new HttpError(409, 'Разговор заполнен. Создайте новый чат.');
    const model = b.model || state.settings.model;
    if (model !== 'Auto' && !config.models.includes(model)) throw new HttpError(400, 'Неизвестная модель.');
    const mode = b.mode || 'Обычный';
    if (!['Обычный', 'Анализ', 'Агент'].includes(mode)) throw new HttpError(400, 'Неизвестный режим.');
    if (b.agent && !agents.some(x => x.id === b.agent)) throw new HttpError(400, 'Неизвестный агент.');
    if (b.fileIds !== undefined && (!Array.isArray(b.fileIds) || b.fileIds.length > 5 || b.fileIds.some((id: unknown) => typeof id !== 'string' || !state.files.some(f => f.id === id)))) throw new HttpError(400, 'Выберите до 5 существующих файлов.');
    if (busy.size >= 2 || busy.has(conversationId)) throw new HttpError(429, 'Дождитесь завершения текущего ответа.');
    calls = calls.filter(time => time > Date.now() - 60_000);
    if (calls.length >= 20) throw new HttpError(429, 'Лимит: 20 запросов в минуту.');
    const requestId = randomUUID();
    const user: ChatMessage = { id: randomUUID(), role: 'user', text: input, time: new Date().toISOString(), status: 'success' };
    const answerId = randomUUID();
    store.update(s => {
      const c = s.conversations.find(x => x.id === conversationId)!;
      if (!c.messages.length) c.title = input.slice(0, 65);
      c.messages.push(user);
      c.updatedAt = user.time;
      c.lastMessage = input;
    });
    busy.add(conversationId);
    calls.push(Date.now());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.flushHeaders();
    const send = (event: unknown) => { if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`); };
    send({ type: 'start', user, answerId, requestId });
    const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': keepalive\n\n'); }, 15_000);
    let partial = '';
    let result: CoreResponse | undefined;
    const trace: CoreTraceEntry[] = [];
    try {
      const core = new SkynetCore({ models: publicModels(config), providerManager: new ProviderManager([new ZaiProvider(config, fetchImpl)]) });
      for await (const chunk of core.stream({ requestId, conversationId, userMessage: input, selectedModel: model, selectedMode: mode, selectedAgent: b.agent, conversationHistory: conversation.messages.filter(x => !x.status || x.status === 'success'), relevantMemory: state.settings.memoryEnabled ? state.memory : [], availableAgents: agents, availableTools: toolManager.list(), timestamp: user.time, signal: controller.signal, fileContext: state.files.filter(f => b.fileIds?.includes(f.id)).map(f => `${f.name}:\n${f.content}`).join('\n\n') }, entry => { trace.push(entry); })) {
        if (chunk.response) result = chunk.response;
        if (!chunk.done) { partial = chunk.text; send({ type: 'delta', text: partial }); }
      }
      if (controller.signal.aborted && !res.destroyed) send({ type: 'error', error: 'Превышено время ожидания ответа. Попробуйте ещё раз.' });
      else if (result?.status === 'error') send({ type: 'error', error: result.responseText });
      const status = controller.signal.aborted ? 'cancelled' : result?.status === 'success' ? 'success' : 'error';
      const message: ChatMessage = { id: answerId, role: 'assistant', text: partial || result?.responseText || 'Ответ остановлен.', time: new Date().toISOString(), status, model: result?.model || model };
      store.update(s => { const c = s.conversations.find(x => x.id === conversationId)!; c.messages.push(message); c.lastMessage = message.text; c.updatedAt = message.time; s.logs = [...trace, ...s.logs].slice(0, 300); });
      send({ type: 'done', message, response: result });
    } catch {
      send({ type: 'error', error: 'Не удалось сохранить результат. Обновите страницу и проверьте журнал приложения в Amvera.' });
    } finally {
      clearTimeout(timer); clearInterval(heartbeat); controller.abort(); busy.delete(conversationId); res.end();
    }
  });
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Маршрут не найден.' }); });
  app.use(express.static(config.publicDir, { index: false, maxAge: '1h' }));
  app.get('/{*path}', (_req, res) => {
    const index = path.join(config.publicDir, 'index.html');
    if (!existsSync(index)) return void res.status(503).send('Интерфейс не собран. Выполните pnpm run build:amvera.');
    res.setHeader('Cache-Control', 'no-cache'); res.sendFile(index);
  });
  app.use((error: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: express.NextFunction) => {
    if (res.headersSent) return void res.end();
    const status = error instanceof HttpError ? error.status : error.type === 'entity.too.large' ? 413 : error instanceof SyntaxError ? 400 : 500;
    res.status(status).json({ error: error instanceof HttpError ? error.message : status === 413 ? 'Запрос слишком большой.' : status === 400 ? 'Некорректный JSON.' : 'Ошибка сервера. Проверьте журнал приложения в Amvera.' });
  });
  return app;
}
