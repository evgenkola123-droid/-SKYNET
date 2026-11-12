import { createApp } from './server-app';
import { readConfig } from './config';
const config = readConfig();
const app = createApp(config);
if (app.locals.database) await app.locals.database.ready();
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log('SKYNET listening on port ' + config.port);
  if (config.authMode === 'legacy' && !config.password) console.warn('Set SKYNET_PASSWORD to enable sign-in.');
  if (!config.apiKey) console.warn('Set ZAI_API_KEY to enable AI responses.');
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 10000).unref(); });
