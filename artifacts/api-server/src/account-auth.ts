import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Database, HttpError } from './db/database';
import type { Config } from './config';

const derive = promisify(scrypt);
export const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export function sessionToken(cookie?: string) {
  const value = cookie?.split(';').map(x => x.trim()).find(x => x.startsWith('skynet_session='))?.slice(15);
  return value && /^[a-f0-9]{64}$/.test(value) ? value : undefined;
}
export function sessionCookie(config: Config, token = '') {
  return 'skynet_session=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + (token ? Math.floor(config.sessionTtlMs / 1000) : 0) + (config.secureCookies ? '; Secure' : '');
}
export const csrfFor = (token: string) => digest('SKYNET csrf:' + token);
export function validCsrf(token: string, header: unknown) {
  return typeof header === 'string' && /^[a-f0-9]{64}$/.test(header) && timingSafeEqual(Buffer.from(csrfFor(token), 'hex'), Buffer.from(header, 'hex'));
}
export async function register(db: Database, username: unknown, password: unknown) {
  if (typeof username !== 'string' || !/^[a-z][a-z0-9_-]{2,31}$/.test(username)) throw new HttpError(400, 'Логин: 3–32 символа, латинские строчные буквы, цифры, _ и -.');
  if (typeof password !== 'string' || password.length < 12 || password.length > 1024) throw new HttpError(400, 'Пароль: от 12 до 1024 символов.');
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, Buffer.from(salt, 'hex'), 64) as Buffer;
  return db.createAccount(username, salt, hash.toString('hex'));
}
export async function login(db: Database, config: Config, username: unknown, password: unknown) {
  if (typeof username !== 'string' || username.length > 32 || typeof password !== 'string' || password.length > 1024) throw new HttpError(401, 'Неверный логин или пароль.');
  const account = await db.account(username);
  // Same expensive operation for unknown users; no plaintext credentials persisted.
  const hash = await derive(password, Buffer.from(account?.salt || '0'.repeat(32), 'hex'), 64) as Buffer;
  if (!account || !timingSafeEqual(hash, Buffer.from(account.password_hash, 'hex'))) throw new HttpError(401, 'Неверный логин или пароль.');
  const token = randomBytes(32).toString('hex');
  await db.saveSession(digest(token), account.id, Date.now() + config.sessionTtlMs);
  return token;
}
