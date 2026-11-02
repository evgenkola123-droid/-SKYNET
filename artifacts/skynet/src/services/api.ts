export async function api<T = { ok: boolean }>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch('/api' + path, { credentials: 'same-origin', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  const data = await response.json().catch(() => ({ error: 'Сервер вернул некорректный ответ.' }));
  if (response.status === 401 && path !== '/login') window.dispatchEvent(new Event('skynet:logout'));
  if (!response.ok) throw new Error(data.error || `Ошибка сервера (${response.status}).`);
  return data;
}
