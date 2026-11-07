import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '@/services/api';
import { SkynetMark } from './skynet-shell';

export function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<{ authenticated: boolean; configured: boolean; mode: string; registrationOpen: boolean }>();
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  async function refresh() {
    try { setSession(await api('/session')); setError(''); } catch (e) { setError((e as Error).message); }
  }
  useEffect(() => {
    void refresh();
    const logout = () => { setSession(s => s ? { ...s, authenticated: false } : s); };
    window.addEventListener('skynet:logout', logout);
    return () => window.removeEventListener('skynet:logout', logout);
  }, []);
  async function login(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (registering) await api('/register', { method: 'POST', body: JSON.stringify({ username, password }) });
      await api('/login', { method: 'POST', body: JSON.stringify({ username, password }) }); setPassword(''); await refresh();
    }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  if (session?.authenticated) return <>{children}</>;
  return <main className="grid min-h-dvh place-items-center bg-background p-6"><section className="w-full max-w-sm rounded-2xl border border-border bg-card p-7 shadow-xl"><SkynetMark /><h1 className="mt-8 text-xl font-semibold">Вход в SKYNET</h1><p className="mt-2 text-sm text-muted-foreground">Ваши разговоры, модели и рабочие материалы.</p>
    {!session ? <div className="mt-6"><p>Подключение к серверу…</p>{error && <button onClick={() => void refresh()} className="mt-3 text-primary">Повторить подключение</button>}</div> : !session.configured ? <p className="mt-6 text-sm leading-6">Для первого запуска задайте в Amvera секрет <code>SKYNET_PASSWORD</code> длиной от 12 символов и перезапустите приложение.</p> : <form onSubmit={login} className="mt-6 space-y-4">{session.mode === 'accounts' && <label className="block text-sm">Логин<input name="username" autoComplete="username" required pattern="[a-z][a-z0-9_\-]{2,31}" minLength={3} maxLength={32} value={username} onChange={e => setUsername(e.target.value)} className="mt-2 w-full rounded-xl border border-border bg-secondary px-3 py-3" /></label>}<label className="block text-sm">Пароль<input type="password" name="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={registering ? 12 : undefined} maxLength={1024} aria-label="Пароль SKYNET" required value={password} onChange={e => setPassword(e.target.value)} className="mt-2 w-full rounded-xl border border-border bg-secondary px-3 py-3 outline-none focus:border-primary" /></label><button type="submit" disabled={busy} className="w-full rounded-xl bg-primary px-4 py-3 font-medium text-primary-foreground disabled:opacity-50">{busy ? 'Подождите…' : registering ? 'Создать аккаунт' : 'Войти'}</button>{session.registrationOpen && <button type="button" className="w-full text-sm text-primary" disabled={busy} onClick={() => { setRegistering(!registering); setError(''); }}>{registering ? 'Уже есть аккаунт? Войти' : 'Зарегистрироваться'}</button>}</form>}
    {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}</section></main>;
}
