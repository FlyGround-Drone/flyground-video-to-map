import {
  plans,
  type Plan,
  type ScanMessage,
  type Result,
  type Packet,
  type ScanRequest,
} from "./reconstruction/profiles";
import { clipRange, keyframes, score, type Sample } from "./reconstruction/selection";
import { meshSchema, validateSplatBytes } from "@flyground/editor/modules/maps/schema";

type Adapter = {
  limits: { maxStorageBufferBindingSize: number; maxStorageBuffersPerShaderStage: number };
  info?: { isFallbackAdapter?: boolean };
};
export async function videoCapable() {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return [];
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  if (
    typeof Worker === "undefined" ||
    typeof OffscreenCanvas === "undefined" ||
    typeof WebAssembly === "undefined" ||
    !globalThis.crypto?.subtle
  )
    return [];
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    gpu?: { requestAdapter: (opts: { powerPreference: string }) => Promise<Adapter | null> };
  };
  try {
    const a = await nav.gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (!a || a.info?.isFallbackAdapter || a.limits.maxStorageBuffersPerShaderStage < 8) return [];
    const binding = a.limits.maxStorageBufferBindingSize;
    const compact = binding < 256e6 || (nav.deviceMemory ?? 8) < 6 || matchMedia("(pointer:coarse)").matches;
    return plans({
      binding,
      compact,
      fast: !compact && binding >= 512e6 && navigator.hardwareConcurrency >= 6,
    });
  } catch {
    return [];
  }
}
function seek(video: HTMLVideoElement, time: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", error);
      video.removeEventListener("error", error);
      video.removeEventListener("seeked", done);
      if (ok) resolve();
      else reject(Error("failed"));
    };
    const error = () => finish(false),
      done = () => finish(true),
      timer = setTimeout(error, 20000);
    signal.addEventListener("abort", error, { once: true });
    video.addEventListener("error", error, { once: true });
    video.addEventListener("seeked", done, { once: true });
    video.currentTime = time;
  });
}
function context(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw Error("failed");
  return ctx;
}
export async function inspectClip(
  video: HTMLVideoElement,
  start: number,
  seconds: number,
  plan: Plan,
  signal: AbortSignal,
  progress: (m: ScanMessage) => void,
) {
  video.pause();
  const count = clipRange(video.duration, start, seconds, plan.seconds);
  const { videoWidth: width, videoHeight: height } = video;
  const ratio = Math.min(1, plan.edge / Math.max(width, height)),
    w = Math.round(width * ratio),
    h = Math.round(height * ratio);
  if (!Number.isFinite(w + h) || Math.min(w, h) < 96 || width * height > 34e6) throw Error("failed");
  const small = context(96, 64),
    samples: Sample[] = [];
  let prev: Uint8Array | undefined;
  for (let i = 0; i < count; i++) {
    const time = start + (i * seconds) / count;
    await seek(video, time, signal);
    small.drawImage(video, 0, 0, 96, 64);
    const p = small.getImageData(0, 0, 96, 64).data;
    const gray = new Uint8Array(96 * 64);
    for (let j = 0; j < gray.length; j++) gray[j] = (p[j * 4] + p[j * 4 + 1] * 2 + p[j * 4 + 2]) >> 2;
    samples.push({ time, ...score(gray, 96, prev) });
    prev = gray;
    progress({ kind: "progress", step: "extracting", fraction: (0.6 * (i + 1)) / count });
  }
  keyframes(samples, plan.frames);
  return samples;
}
async function extract(
  video: HTMLVideoElement,
  plan: Plan,
  signal: AbortSignal,
  progress: (m: ScanMessage) => void,
  samples: Sample[],
) {
  const scale = Math.min(1, plan.edge / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.round(video.videoWidth * scale),
    h = Math.round(video.videoHeight * scale);
  const selected = keyframes(samples, plan.frames),
    ctx = context(w, h),
    frames: Packet[] = [];
  for (const sample of selected) {
    await seek(video, sample.time, signal);
    ctx.drawImage(video, 0, 0, w, h);
    frames.push({ w, h, pixels: ctx.getImageData(0, 0, w, h).data });
    progress({
      kind: "progress",
      step: "extracting",
      fraction: 0.6 + (0.4 * frames.length) / selected.length,
    });
  }
  return frames;
}

export async function reconstruct(
  video: HTMLVideoElement,
  start: number,
  seconds: number,
  plan: Plan,
  signal: AbortSignal,
  progress: (m: ScanMessage) => void,
  samples?: Sample[],
  consent = false,
) {
  signal.throwIfAborted();
  clipRange(video.duration, start, seconds, plan.seconds);
  video.pause();
  const checked = samples ?? (await inspectClip(video, start, seconds, plan, signal, progress));
  signal.throwIfAborted();
  const worker = new Worker("/studio/reconstruction.js", { type: "module" });
  const ac = new AbortController();
  try {
    return await new Promise<Result>((resolve, reject) => {
      const stop = () => reject(Error("abort"));
      signal.addEventListener("abort", stop, { signal: ac.signal });
      let timer: ReturnType<typeof setTimeout>;
      function reset() {
        clearTimeout(timer);
        timer = setTimeout(() => reject(Error("gpuError")), 180000);
      }
      reset();
      ac.signal.addEventListener("abort", () => clearTimeout(timer));
      worker.onerror = worker.onmessageerror = () => reject(Error("gpuError"));
      worker.onmessage = async ({ data }: MessageEvent<ScanMessage>) => {
        reset();
        try {
          if (data.kind === "error") reject(Error(data.reason));
          else if (data.kind === "ready") {
            const frames = await extract(
              video,
              plan,
              ac.signal,
              (m) => {
                reset();
                progress(m);
              },
              checked,
            );
            ac.signal.throwIfAborted();
            worker.postMessage(
              { kind: "start", frames } satisfies ScanRequest,
              frames.map((f) => f.pixels.buffer as ArrayBuffer),
            );
          } else if (data.kind === "preview" || data.kind === "result") {
            validateSplatBytes(data.result.bytes);
            if (data.result.surface) meshSchema.parse(data.result.surface);
            if (data.kind === "result") resolve(data.result);
            else progress(data);
          } else progress(data);
        } catch (e) {
          reject(e);
        }
      };
      worker.postMessage({ kind: "prepare", plan, consent } satisfies ScanRequest);
    });
  } finally {
    ac.abort();
    worker.terminate();
  }
}
