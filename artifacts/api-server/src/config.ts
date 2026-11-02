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
  return {
    port, password, apiBase: apiBase.replace(/\/$/, ''), apiKey: env.ZAI_API_KEY || '', model, models,
    dataDir: env.DATA_DIR || (env.AMVERA ? '/data' : path.resolve('data')),
    publicDir: path.resolve(env.SKYNET_PUBLIC_DIR || 'artifacts/skynet/dist/public'),
    secureCookies: env.NODE_ENV === 'production',
    timeoutMs: 120_000,
    maxTokens: Math.max(128, Math.min(8192, Number(env.ZAI_MAX_TOKENS) || 4096)),
  };
}
