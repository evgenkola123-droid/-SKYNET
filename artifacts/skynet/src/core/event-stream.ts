/** Decode SSE across arbitrary UTF-8/chunk boundaries. */
export async function* eventData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data: string[] = [];
  const line = (value: string) => {
    if (value.endsWith('\r')) value = value.slice(0, -1);
    if (value === '') {
      const result = data.length ? data.join('\n') : undefined;
      data = [];
      return result;
    }
    if (value.startsWith('data:')) data.push(value.slice(5).replace(/^ /, ''));
    return undefined;
  };
  try {
    while (true) {
      const chunk = await reader.read();
      buffer += decoder.decode(chunk.value, { stream: !chunk.done });
      if (buffer.length > 1_000_000) throw new Error('Слишком большой фрагмент ответа.');
      let end: number;
      while ((end = buffer.indexOf('\n')) !== -1) {
        const value = line(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (value !== undefined) yield value;
      }
      if (chunk.done) {
        if (buffer) line(buffer);
        const value = line('');
        if (value !== undefined) yield value;
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
