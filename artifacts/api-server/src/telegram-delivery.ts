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
  const timeout = AbortSignal.timeout(30000);
  const boundedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  if (boundedSignal.aborted) return { ok: false, retryable: false, status: 0, reason: 'aborted' };
  try {
    const response = await transport('https://api.telegram.org/bot' + botToken + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: boundedSignal,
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

/** Split at Unicode code-point boundaries while respecting UTF-16 length validation. */
export function splitTelegramText(value: string, maxLength = 4096): string[] {
  if (!Number.isInteger(maxLength) || maxLength < 2 || maxLength > 4096) throw new Error('Invalid Telegram message limit');
  if (!value.length) return [];
  const parts: string[] = [];
  let part = '';
  for (const char of value) {
    if (part.length + char.length > maxLength) {
      parts.push(part);
      part = '';
    }
    part += char;
  }
  if (part) parts.push(part);
  return parts;
}

/**
 * Deliver a multi-part response sequentially. Stop immediately on failure:
 * retrying an ambiguous network failure may duplicate a message in Telegram.
 * The caller must persist progress before attempting a later recovery.
 */
export async function deliverTelegramChunks(
  botToken: string,
  chatId: string,
  text: string,
  transport: TelegramTransport,
  signal?: AbortSignal,
): Promise<{ ok: true; delivered: number; messageIds: number[] } | { ok: false; delivered: number; messageIds: number[]; error: TelegramDeliveryResult }> {
  const chunks = splitTelegramText(text);
  const messageIds: number[] = [];
  for (const chunk of chunks) {
    if (signal?.aborted) return { ok: false, delivered: messageIds.length, messageIds, error: { ok: false, retryable: false, status: 0, reason: 'aborted' } };
    const result = await sendTelegramText(botToken, chatId, chunk, transport, signal);
    if (!result.ok) return { ok: false, delivered: messageIds.length, messageIds, error: result };
    messageIds.push(result.messageId);
  }
  return { ok: true, delivered: messageIds.length, messageIds };
}

