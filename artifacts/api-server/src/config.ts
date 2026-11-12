import path from 'node:path';

export type Config = ReturnType<typeof readConfig>;
export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const model = env.ZAI_MODEL || 'glm-4.5-flash';
  const models = [...new Set((env.ZAI_MODELS || `${model},glm-4.5-flash,glm-4.7`).split(',').map(x => x.trim()).filter(Boolean))];
  if (!models.includes(model)) models.unshift(model);
  const apiBase = env.ZAI_BASE_URL || 'https://api.z.ai/api/paas/v4';
  const url = new URL(apiBase);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('ZAI_BASE_URL должен быть HTTPS-адресом без пароля и параметров.');
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Некорректный PORT.');
  const password = env.SKYNET_PASSWORD || '';
  if (password && password.length < 12) throw new Error('SKYNET_PASSWORD должен содержать не менее 12 символов.');
  const authMode = env.AUTH_MODE || 'legacy';
  if (!['legacy', 'accounts'].includes(authMode)) throw new Error('AUTH_MODE: legacy или accounts.');
  const databaseUrl = env.DATABASE_URL || '';
  if (authMode === 'accounts' && !databaseUrl) throw new Error('Для режима accounts нужен DATABASE_URL.');
  const proxyHops = Number(env.PROXY_HOPS || 0);
  if (!Number.isInteger(proxyHops) || proxyHops < 0 || proxyHops > 3) throw new Error('Некорректный PROXY_HOPS.');
  const publicOrigin = env.PUBLIC_ORIGIN || '';
  if (publicOrigin && new URL(publicOrigin).origin !== publicOrigin) throw new Error('PUBLIC_ORIGIN должен быть origin без пути.');
  const telegramBotUsername = (env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '');
  if (telegramBotUsername && !/^[a-z][a-z0-9_]{1,28}bot$/i.test(telegramBotUsername)) {
    throw new Error('TELEGRAM_BOT_USERNAME должен содержать имя бота Telegram без ссылки.');
  }
  const telegramWebhookSecret = env.TELEGRAM_WEBHOOK_SECRET || '';
  if (telegramWebhookSecret && (telegramWebhookSecret.length < 16 || telegramWebhookSecret.length > 256 || !/^[A-Za-z0-9_-]+$/.test(telegramWebhookSecret))) throw new Error('TELEGRAM_WEBHOOK_SECRET: 16–256 символов A-Z, a-z, 0-9, _ или -.');
  return {
    aiRequirePermit: env.NODE_ENV === 'production' || env.ZAI_REQUIRE_PERMIT === 'true',
    telegramWebhookSecret, telegramBotUsername,
    authMode, databaseUrl, proxyHops, publicOrigin, registrationOpen: env.REGISTRATION_OPEN === 'true',
    sessionTtlMs: 7 * 86400000,
    port, password, apiBase: apiBase.replace(/\/$/, ''), apiKey: env.ZAI_API_KEY || '', model, models,
    dataDir: env.DATA_DIR || (env.AMVERA ? '/data' : path.resolve('data')),
    publicDir: path.resolve(env.SKYNET_PUBLIC_DIR || 'artifacts/skynet/dist/public'),
    secureCookies: env.NODE_ENV === 'production',
    timeoutMs: 120_000,
    maxTokens: Math.max(128, Math.min(8192, Number(env.ZAI_MAX_TOKENS) || 4096)),
  };
}

