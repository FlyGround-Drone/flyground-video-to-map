import models from "./models.json";
import type { Report, Variant } from "./profiles";
import { sourceReader } from "./assemble";
import { cacheKey, cacheName } from "./profiles";

export async function weights(variant: Variant, report: Report, consent: boolean) {
  const { sha256, bytes, upstream, sourceBytes } = models[variant];
  const url =
    "https://huggingface.co/" +
    (models.revision ? models.repo + "/resolve/" + models.revision + "/" + sha256 + ".onnx" : upstream);
  const key = cacheKey(variant);
  let cache: Cache | undefined;
  try {
    cache = await globalThis.caches?.open(cacheName);
  } catch {
    // Storage can be disabled. A verified in-memory model is still usable.
  }
  const cached = await cache?.match(key).catch(() => undefined);
  if (!cached && !consent) throw Error("modelError");
  const response =
    cached ?? (await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" }));
  if (!response.ok || !response.body) throw Error("modelError");
  const data = new Uint8Array(bytes);
  const source = !cached && !models.revision;
  const size = source ? sourceBytes : bytes;
  const receive = source
    ? await sourceReader(variant, data)
    : (chunk: Uint8Array, pos: number) => data.set(chunk, pos);
  const reader = response.body.getReader();
  let pos = 0,
    notified = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (pos + value.byteLength > size) throw Error("modelError");
      receive(value, pos);
      pos += value.byteLength;
      if (pos - notified > size / 80) {
        report({ kind: "progress", step: "downloading", fraction: pos / size });
        notified = pos;
      }
    }
    const hash = await crypto.subtle.digest("SHA-256", data);
    if (
      pos !== size ||
      [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("") !== sha256
    )
      throw Error("modelError");
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (cached) await cache?.delete(key);
    throw error;
  }
  if (!cached && cache) await cache.put(key, new Response(data)).catch(() => undefined);
  return data;
}
