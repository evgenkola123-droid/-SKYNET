import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const origin = 'http://localhost:3000';
const output = process.env.BROWSER_RESULTS_DIR;
if (!output || !process.env.CHROME_BIN) throw new Error('Set BROWSER_RESULTS_DIR and CHROME_BIN');
await mkdir(output, { recursive: true });

const checks = [];
const mark = label => { checks.push(label); console.log('PASS: ' + label); };
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true });
const password = randomBytes(24).toString('base64url');
const suffix = randomBytes(4).toString('hex');
const mobileName = 'mobile-' + suffix;
const desktopName = 'desktop-' + suffix;
let nextUpdate = 10000;
let blockedExternal = 0;
const pageErrors = [];

async function makePage(options) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    blockedExternal++;
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', e => pageErrors.push(e.message));
  return page;
}

async function enter(page, name, register) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  if (register) await page.getByRole('button', { name: 'Зарегистрироваться' }).click();
  const username = page.getByRole('textbox', { name: 'Логин' });
  await username.fill('invalid.name');
  assert.equal(await username.evaluate(e => e.validity.patternMismatch), true);
  await username.fill(name);
  await page.getByLabel('Пароль SKYNET').fill(password);
  await page.getByRole('button', { name: register ? 'Создать аккаунт' : 'Войти', exact: true }).click();
  await page.getByRole('heading', { name: 'Чат', exact: true }).waitFor();
}

async function settings(page, mobile) {
  if (mobile) await page.getByTestId('link-nav-more-mobile').click();
  await page.getByRole('link', { name: /^Настройки(?: →)?$/ }).click();
  await page.getByRole('heading', { name: 'Telegram', exact: true }).waitFor();
}

async function checkLayout(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
}

async function code(page) {
  const url = await page.getByRole('link', { name: 'Открыть Telegram' }).getAttribute('href');
  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://t.me');
  assert.equal(parsed.pathname, '/skynet_ci_bot');
  const token = parsed.searchParams.get('start');
  assert.match(token, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(await page.locator('#telegram-title').locator('..').locator('code').textContent(), '/start ' + token);
  return token;
}

async function webhook(text) {
  return fetch(origin + '/api/integrations/telegram/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'ci-fixture-webhook-secret' },
    body: JSON.stringify({ update_id: nextUpdate++, message: { chat: { id: 734535, type: 'private' }, from: { id: 734535 }, text } }),
  });
}

try {
  const mobile = await makePage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const desktop = await makePage({ viewport: { width: 1280, height: 900 } });
  await enter(mobile, mobileName, true);
  await settings(mobile, true);
  await mobile.getByText('Telegram не привязан.', { exact: true }).waitFor();
  await checkLayout(mobile);
  mark('Mobile registration, login validation and navigation to settings');
  await enter(desktop, desktopName, true);
  await settings(desktop, false);
  await desktop.getByText('Telegram не привязан.', { exact: true }).waitFor();
  await checkLayout(desktop);
  mark('Desktop registration and navigation in an isolated browser context');
  await desktop.screenshot({ path: path.join(output, 'desktop.png') });

  await mobile.clock.install();
  await mobile.getByRole('button', { name: 'Получить код привязки' }).click();
  await mobile.getByRole('link', { name: 'Открыть Telegram' }).waitFor();
  await mobile.clock.fastForward(601000);
  await mobile.getByRole('link', { name: 'Открыть Telegram' }).waitFor({ state: 'hidden' });
  mark('Expired pairing link is removed from the UI');
  await mobile.getByRole('button', { name: 'Получить код привязки' }).click();
  const previous = await code(mobile);
  await mobile.getByRole('button', { name: 'Получить новый код' }).click();
  await mobile.getByText('/start ' + previous, { exact: true }).waitFor({ state: 'hidden' });
  const current = await code(mobile);
  assert.notEqual(previous, current);
  assert.equal((await webhook('/start ' + previous)).status, 403);
  assert.deepEqual(await (await webhook('/start ' + current)).json(), { ok: true, linked: true });
  mark('Replacement invalidates the old code; the local webhook consumes the selected link');
  await mobile.getByRole('button', { name: 'Проверить привязку' }).click();
  await mobile.getByText('Telegram привязан.', { exact: true }).waitFor();
  await mobile.getByRole('link', { name: 'Открыть Telegram' }).waitFor({ state: 'hidden' });
  await checkLayout(mobile);
  await mobile.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true });
  const ownerStatus = desktop.waitForResponse(r => r.url() === origin + '/api/integrations/telegram/link' && r.request().method() === 'GET');
  await desktop.getByRole('button', { name: 'Проверить привязку' }).click();
  assert.deepEqual(await (await ownerStatus).json(), { linked: false });
  await desktop.getByText('Telegram не привязан.', { exact: true }).waitFor();
  assert.equal(await desktop.getByRole('button', { name: 'Отвязать Telegram' }).count(), 0);
  mark('Linked mobile account and independent unlinked desktop account');
  await mobile.getByRole('button', { name: 'Выйти' }).click();
  await mobile.getByRole('heading', { name: 'Вход в SKYNET' }).waitFor();
  await enter(mobile, mobileName, false);
  await settings(mobile, true);
  await mobile.getByText('Telegram привязан.', { exact: true }).waitFor();
  mark('Logout and sign-in preserve the owner’s link');
  mobile.once('dialog', dialog => dialog.accept());
  await mobile.getByRole('button', { name: 'Отвязать Telegram' }).click();
  await mobile.getByText('Telegram не привязан.', { exact: true }).waitFor();
  assert.equal((await webhook('message after unlink')).status, 403);
  mark('Unlink stops subsequent webhook messages for that sender');
  assert.deepEqual(pageErrors, []);
  mark('No uncaught page errors');
  await writeFile(path.join(output, 'results.json'), JSON.stringify({
    browser: 'Chrome', version: browser.version(), widths: [390, 1280], checks,
    blockedExternalRequests: blockedExternal, liveTelegramCalls: 0, liveZaiCalls: 0,
  }, null, 2));
} finally { await browser.close(); }
