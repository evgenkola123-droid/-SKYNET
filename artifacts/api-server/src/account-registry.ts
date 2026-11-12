import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type Account = { id: string; username: string; salt: string; passwordHash: string };
const usernamePattern = /^[a-z][a-z0-9_-]{2,31}$/;
const equal = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/** Persistent account registry. Not connected to legacy single-password HTTP login. */
export class AccountRegistry {
  private readonly filename: string;
  private accounts: Account[];
  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.filename = path.join(directory, 'accounts.json');
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.filename, 'utf8'));
      if (!Array.isArray(parsed) || !parsed.every((x: unknown) => {
        if (!x || typeof x !== 'object') return false;
        const a = x as Record<string, unknown>;
        return typeof a.id === 'string' && /^[a-f0-9]{32}$/.test(a.id) &&
          typeof a.username === 'string' && usernamePattern.test(a.username) &&
          typeof a.salt === 'string' && /^[a-f0-9]{32}$/.test(a.salt) &&
          typeof a.passwordHash === 'string' && /^[a-f0-9]{128}$/.test(a.passwordHash);
      })) throw new Error('Некорректный реестр пользователей.');
      const names = parsed.map(x => x.username);
      if (new Set(names).size !== names.length) throw new Error('Дублирующиеся пользователи.');
      this.accounts = parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      this.accounts = [];
    }
  }
  create(username: string, password: string): string {
    const name = username.toLowerCase();
    if (!usernamePattern.test(name) || username !== name) throw new Error('Некорректное имя пользователя.');
    if (typeof password !== 'string' || password.length < 12 || password.length > 1024) throw new Error('Пароль должен содержать от 12 до 1024 символов.');
    if (this.accounts.some(a => a.username === name)) throw new Error('Имя пользователя занято.');
    const salt = randomBytes(16).toString('hex');
    const account: Account = { id: randomBytes(16).toString('hex'), username: name, salt, passwordHash: scryptSync(password, Buffer.from(salt, 'hex'), 64).toString('hex') };
    const next = [...this.accounts, account];
    this.save(next);
    this.accounts = next;
    return account.id;
  }
  verify(username: string, password: string): string | undefined {
    if (typeof username !== 'string' || typeof password !== 'string' || password.length > 1024) return undefined;
    const account = this.accounts.find(a => a.username === username);
    if (!account) return undefined;
    const actual = scryptSync(password, Buffer.from(account.salt, 'hex'), 64);
    return equal(actual, Buffer.from(account.passwordHash, 'hex')) ? account.id : undefined;
  }
  private save(accounts: Account[]) {
    const temporary = this.filename + '.' + randomBytes(8).toString('hex') + '.tmp';
    writeFileSync(temporary, JSON.stringify(accounts), { mode: 0o600, flag: 'wx' });
    renameSync(temporary, this.filename);
  }
}
