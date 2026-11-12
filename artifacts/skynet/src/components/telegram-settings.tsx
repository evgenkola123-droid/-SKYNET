import { useEffect, useState } from 'react';
import { api } from '@/services/api';

interface TelegramLink { linked: boolean }
interface Pairing { token: string; expiresInSeconds: number; startUrl?: string }

const endpoint = '/integrations/telegram';
const button = 'rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm disabled:opacity-50';

export function TelegramSettings() {
  const [linked, setLinked] = useState<boolean>();
  const [pairing, setPairing] = useState<(Pairing & { expiresAt: number })>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api<TelegramLink>(endpoint + '/link', { signal: controller.signal })
      .then(state => { if (!controller.signal.aborted) setLinked(state.linked); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!pairing) return;
    const expire = () => {
      if (Date.now() >= pairing.expiresAt) setPairing(undefined);
    };
    const timer = window.setTimeout(expire, Math.max(0, pairing.expiresAt - Date.now()));
    document.addEventListener('visibilitychange', expire);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', expire); };
  }, [pairing]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось обновить привязку Telegram.'); }
    finally { setBusy(false); }
  }

  async function refresh() {
    const state = await api<TelegramLink>(endpoint + '/link');
    setLinked(state.linked);
    if (state.linked) setPairing(undefined);
  }

  async function issueCode() {
    setPairing(undefined);
    const data = await api<Pairing>(endpoint + '/pairing', { method: 'POST' });
    setPairing({ ...data, expiresAt: Date.now() + data.expiresInSeconds * 1000 });
  }

  async function unlink() {
    await api(endpoint + '/link', { method: 'DELETE' });
    setLinked(false);
    setPairing(undefined);
  }

  return <section aria-labelledby="telegram-title" className="mt-5 max-w-2xl space-y-4 rounded-2xl border border-border bg-card p-5">
    <h3 id="telegram-title" className="font-semibold">Telegram</h3>
    <p aria-live="polite" className="text-sm text-muted-foreground">
      {linked === true ? 'Telegram привязан.' : linked === false ? 'Telegram не привязан.' : 'Проверка привязки…'}
    </p>
    {pairing && <div className="space-y-3">
      <p className="text-sm">Отправьте команду боту в личном чате. Код действует 10 минут.</p>
      <code className="block select-all break-all rounded-xl bg-secondary p-3">/start {pairing.token}</code>
      {pairing.startUrl && <a className="inline-block rounded-xl bg-primary px-4 py-2.5 text-sm text-primary-foreground"
        href={pairing.startUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        Открыть Telegram
      </a>}
    </div>}
    <div className="flex flex-wrap gap-2">
      {linked === false && <button type="button" className={button} disabled={busy} onClick={() => void perform(issueCode)}>
        {pairing ? 'Получить новый код' : 'Получить код привязки'}
      </button>}
      <button type="button" className={button} disabled={busy} onClick={() => void perform(refresh)}>Проверить привязку</button>
      {linked && <button type="button" className={button} disabled={busy} onClick={() => {
        if (window.confirm('Отвязать Telegram от этого аккаунта?')) void perform(unlink);
      }}>Отвязать Telegram</button>}
    </div>
    {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
  </section>;
}
