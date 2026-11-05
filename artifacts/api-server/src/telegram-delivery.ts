export type TelegramDeliveryResult =
  | { ok: true; messageId: number }
  | { ok: false; retryable: boolean; status: number; reason: string };

export type TelegramTransport = (url: string, init: RequestInit) => Promise<Response>;

export async function sendTelegramText(
  botToken: string,
  chatId: string,
  text: string,
  transport: TelegramTransport,
  signal?: AbortSignal,
): Promise<TelegramDeliveryResult> {
  if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(botToken)) return { ok: false, retryable: false, status: 0, reason: 'invalid-bot-token' };
  if (!/^-?\d{1,20}$/.test(chatId) || !text.trim() || text.length > 4096) {
    return { ok: false, retryable: false, status: 0, reason: 'invalid-message' };
  }
  try {
    const response = await transport('https://api.telegram.org/bot' + botToken + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal,
    });
    if (!response.ok) {
      return { ok: false, retryable: response.status === 429 || response.status >= 500, status: response.status, reason: 'telegram-http-error' };
    }
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object' || !('ok' in body) || body.ok !== true ||
        !('result' in body) || !body.result || typeof body.result !== 'object' ||
        !('message_id' in body.result) || !Number.isSafeInteger(body.result.message_id)) {
      return { ok: false, retryable: false, status: response.status, reason: 'invalid-telegram-response' };
    }
    return { ok: true, messageId: body.result.message_id as number };
  } catch {
    return { ok: false, retryable: true, status: 0, reason: 'network-error' };
  }
}

/** Split by Unicode code points so long model responses fit Telegram's 4096-character limit. */
export function splitTelegramText(value: string, maxLength = 4096): string[] {
  if (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > 4096) throw new Error('Invalid Telegram message limit');
  const chars = Array.from(value);
  if (!chars.length) return [];
  const parts: string[] = [];
  for (let i = 0; i < chars.length; i += maxLength) {
    parts.push(chars.slice(i, i + maxLength).join(''));
  }
  return parts;
}
