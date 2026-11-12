import { issueAiTestPermit, parseTelegramAiArgs } from './ai-test-permit';
import { readConfig } from './config';
import { processTelegramAiBatch } from './telegram-ai';
import { processTelegramOutboxBatch } from './telegram-outbox';
import { Database, postgresDriver } from './db/database';
import { importLegacy, rollbackLegacy } from './db/legacy-migration';
import { register } from './account-auth';
import { linkedOwnerIds, singleLinkedOwner, parseLinkedTestArgs, testLinkedTelegramOnce } from './telegram-test-once';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
const db = new Database(postgresDriver(process.env.DATABASE_URL));
const cliArgs = process.argv.slice(2);
const serve = cliArgs.at(-1) === '--serve';
if (serve) cliArgs.pop();
// Keep the normal authenticated app healthy while an explicit one-shot command
// runs. No inline code, public admin endpoint, timer or background retry.
if (serve) await import('./index');
try {
  const [command, ...args] = cliArgs;
  if (command === 'migrate') { await db.migrate(); console.log('Schema migrated'); }
  else if (command === 'create-user') {
    await db.ready();
    const id = await register(db, process.env.SKYNET_BOOTSTRAP_USERNAME, process.env.SKYNET_BOOTSTRAP_PASSWORD);
    console.log(JSON.stringify({ userId: id }));
  } else if (command === 'import-legacy') {
    await db.ready();
    if (!args[0] || !args[1]) throw new Error('import-legacy <file> <owner-id> [--apply]');
    console.log(JSON.stringify(await importLegacy(db, args[0], args[1], args[2] === '--apply')));
  } else if (command === 'rollback-legacy') {
    await db.ready();
    if (!args[0] || !args[1] || args[2] !== '--apply') throw new Error('rollback-legacy <source-hash> <owner-id> --apply');
    console.log(await rollbackLegacy(db, args[0], args[1]));
  } else if (command === 'telegram-status') {
    if (args.length) throw new Error('telegram-status takes no arguments');
    await db.ready();
    const pendingIn = await db.pendingTelegramInbound(20);
    const pendingOut = await db.pendingTelegramOutbox(20);
    console.log(JSON.stringify({
      linkedOwnerIds: await linkedOwnerIds(db),
      aiTestPermit: (await db.driver.query('SELECT user_id,model,max_tokens,used_at,request_id FROM ai_test_permit')).rows,
      pendingInboundSample: pendingIn.length,
      pendingOutboundSample: pendingOut.length,
      sampleLimit: 20,
      note: 'Counts are bounded samples, not global queue totals. No messages were sent.',
    }));
  } else if (command === 'telegram-test-once') {
    const model = parseLinkedTestArgs(args);
    if (process.env.SKYNET_ALLOW_PAID_API !== 'true') throw new Error('SKYNET_ALLOW_PAID_API=true is required');
    await db.ready();
    console.log(JSON.stringify(await testLinkedTelegramOnce(db, readConfig(), model, process.env.TELEGRAM_BOT_TOKEN || '', fetch)));
  } else if (command === 'telegram-ai') {
    const limit = parseTelegramAiArgs(args);
    if (process.env.SKYNET_ALLOW_PAID_API !== 'true') {
      throw new Error('SKYNET_ALLOW_PAID_API=true is required; operator authorization must be obtained separately');
    }
    const config = readConfig(process.env);
    if (!config.apiKey) throw new Error('ZAI_API_KEY is required for Telegram AI');
    if (config.authMode !== 'accounts') throw new Error('Telegram AI requires AUTH_MODE=accounts');
    await db.ready();
    console.log(JSON.stringify(await processTelegramAiBatch(db, { ...config, aiRequirePermit: true }, fetch, limit)));
  } else if (command === 'ai-permit-status') {
    if (args.length) throw new Error('ai-permit-status takes no arguments');
    await db.ready();
    console.log(JSON.stringify((await db.driver.query('SELECT user_id,model,max_tokens,created_at,used_at,request_id FROM ai_test_permit')).rows));
  } else if (command === 'ai-authorize-once') {
    if (args.length !== 3 || args[2] !== '--apply') throw new Error('ai-authorize-once <owner-id> <model> --apply; requires confirmed unused owner authorization');
    const config = readConfig();
    if (!config.models.includes(args[1])) throw new Error('Model is not enabled');
    await db.ready();
    const ownerId = args[0] === '--linked' ? await singleLinkedOwner(db) : args[0];
    await issueAiTestPermit(db, ownerId, args[1], config.maxTokens);
    console.log('Single-use test permit created; no API request made');
  } else if (command === 'telegram-deliver') {
    await db.ready();
    if (args[0] !== '--apply' || args.length !== 1) {
      throw new Error('telegram-deliver requires --apply; this sends real Telegram messages');
    }
    const token = process.env.TELEGRAM_BOT_TOKEN || '';
    if (!/^[0-9]+:[A-Za-z0-9_-]{20,}$/.test(token)) {
      throw new Error('TELEGRAM_BOT_TOKEN is required for delivery');
    }
    console.log(JSON.stringify(await processTelegramOutboxBatch(db, token, fetch, 10)));
  } else if (command === 'telegram-quarantine') {
    await db.ready();
    if (args.length !== 1 || args[0] !== '--apply') throw new Error('telegram-quarantine requires exactly --apply');
    console.log(JSON.stringify({ quarantined: await db.quarantineStaleTelegramSends() }));
  } else throw new Error('Commands: migrate, create-user, import-legacy, rollback-legacy, telegram-status, telegram-ai --apply --allow-paid-api, telegram-deliver --apply, telegram-quarantine --apply');
} catch (error) {
  console.error(JSON.stringify({ adminCommand: cliArgs[0], ok: false,
    error: error instanceof Error ? error.message.replace(/(?:postgres(?:ql)?:\/\/|Bearer\s+)\S+/gi, '[redacted]') : 'Admin command failed' }));
  if (!serve) process.exitCode = 1;
} finally { await db.close(); }

