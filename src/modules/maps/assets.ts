import { maxAircraftBytes } from "../drones/model";
import { meshSchema, MAX_COLLISION_BYTES, MAX_SCAN_BYTES, validateSplatBytes } from "./schema";
import { unpack } from "../studio/library";
import { validateModel } from "./model";
import type { MapFileKind } from "./contracts";

export const fileLimits = {
  library: MAX_SCAN_BYTES,
  scan: MAX_SCAN_BYTES,
  model: MAX_SCAN_BYTES,
  collision: MAX_COLLISION_BYTES,
  audio: 12_000_000,
  cover: 2_000_000,
  aircraft: maxAircraftBytes,
  replay: 12_000_000,
};

function tag(view: DataView, at: number) {
  return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at, 4));
}

function riff(view: DataView, type: string) {
  if (tag(view, 0) !== "RIFF" || view.getUint32(4, true) + 8 !== view.byteLength || tag(view, 8) !== type)
    throw new Error("Invalid media file.");
}

// PCM only. A 60-second ceiling bounds the decoded sample buffers even for low sample rates.
function validateAudio(view: DataView) {
  riff(view, "WAVE");
  const channels = view.getUint16(22, true),
    rate = view.getUint32(24, true);
  if (
    tag(view, 12) !== "fmt " ||
    view.getUint32(16, true) !== 16 ||
    view.getUint16(20, true) !== 1 ||
    ![1, 2].includes(channels) ||
    rate < 8000 ||
    rate > 48000 ||
    view.getUint16(34, true) !== 16 ||
    view.getUint32(28, true) !== rate * channels * 2 ||
    view.getUint16(32, true) !== channels * 2
  )
    throw new Error("Use a mono or stereo 16-bit PCM WAV.");
  for (let at = 36; at + 8 <= view.byteLength;) {
    const length = view.getUint32(at + 4, true);
    if (tag(view, at) === "data") {
      if (
        length &&
        length % (channels * 2) === 0 &&
        at + 8 + length === view.byteLength &&
        length <= rate * channels * 120
      )
        return;
      break;
    }
    at += 8 + length + (length & 1);
  }
  throw new Error("Use a WAV file of up to 60 seconds.");
}

function validateCover(view: DataView) {
  riff(view, "WEBP");
  const format = tag(view, 12),
    bits = view.getUint32(21, true);
  const [width, height] =
    format === "VP8 " && (view.getUint32(22) & 0xffffff) === 0x9d012a
      ? [view.getUint16(26, true) & 16383, view.getUint16(28, true) & 16383]
      : format === "VP8L" && view.getUint8(20) === 47
        ? [(bits & 16383) + 1, ((bits >>> 14) & 16383) + 1]
        : [0, 0];
  const length = view.getUint32(16, true);
  if (!width || !height || width > 2048 || height > 2048 || 20 + length + (length & 1) !== view.byteLength)
    throw new Error("Choose a still WebP cover up to 2048 pixels wide and tall.");
}

export function readCollision(bytes: ArrayBuffer) {
  if (bytes.byteLength > MAX_COLLISION_BYTES)
    throw new Error("Collision files are limited to 2 MB and 12,000 triangles.");
  return meshSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
}

export function validateMapFile(kind: MapFileKind, bytes: ArrayBuffer) {
  if (bytes.byteLength < 32 || bytes.byteLength > fileLimits[kind])
    throw new Error("This file exceeds the hosted format limit.");
  switch (kind) {
    case "library":
      unpack(bytes);
      break;
    case "scan":
      validateSplatBytes(bytes);
      break;
    case "model":
      validateModel(bytes);
      break;
    case "collision":
      readCollision(bytes);
      break;
    case "audio":
      validateAudio(new DataView(bytes));
      break;
    case "cover":
      validateCover(new DataView(bytes));
      break;
  }
}
