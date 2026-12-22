export async function boundedFetch(
  url: string,
  limit: number,
  signal: AbortSignal,
  progress?: (fraction: number) => void,
  options?: { credentials: "omit"; cache: RequestCache },
): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal, credentials: "same-origin", ...options });
  if (!response.ok || !response.body)
    throw new Error(`Map file unavailable (${response.status}). Retry or return to the library.`);
  const expected = Number(response.headers.get("content-length")) || 0;
  if (expected > limit) {
    await response.body.cancel();
    throw new Error("Map file exceeds the local size budget.");
  }
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        await reader.cancel();
        throw new Error("Map file exceeds the local size budget.");
      }
      chunks.push(value);
      progress?.(expected ? Math.min(0.99, total / expected) : 0);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  progress?.(1);
  return bytes.buffer;
}
