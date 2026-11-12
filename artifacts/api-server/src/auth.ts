import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Config } from './config';

const COOKIE = 'skynet_session';
const equal = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
export function createAuth(config: Config) {
  const secret = scryptSync(config.password, 'SKYNET session v1', 32);
  const expected = scryptSync(config.password, 'SKYNET login v1', 32);
  const sign = (value: string) => createHmac('sha256', secret).update(value).digest('hex');
  return {
    checkPassword(value: unknown) {
      return !!config.password && typeof value === 'string' && value.length <= 1024 && equal(scryptSync(value, 'SKYNET login v1', 32), expected);
    },
    authenticated(cookie?: string) {
      if (!config.password || !cookie) return false;
      const token = cookie.split(';').map(x => x.trim()).find(x => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
      if (!token) return false;
      const [payload, signature, extra] = token.split('.');
      if (!payload || payload.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(payload) || !signature || extra || !/^[a-f0-9]{64}$/.test(signature)) return false;
      if (!equal(Buffer.from(signature, 'hex'), Buffer.from(sign(payload), 'hex'))) return false;
      try { return Number(JSON.parse(Buffer.from(payload, 'base64url').toString()).expires) > Date.now(); } catch { return false; }
    },
    cookie(clear = false) {
      const payload = Buffer.from(JSON.stringify({ expires: Date.now() + 7 * 86400_000, nonce: randomBytes(16).toString('hex') })).toString('base64url');
      return `${COOKIE}=${clear ? '' : `${payload}.${sign(payload)}`}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${clear ? 0 : 7 * 86400}${config.secureCookies ? '; Secure' : ''}`;
    },
  };
}
