import { validateSplatBytes } from "@flyground/editor/modules/maps/schema";

const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
const sigmoid = (n: number) => 1 / (1 + Math.exp(-n));
// Splat.js sigmoid-DC training state, stride 16. Both formats use WXYZ.
export function encodeSplats(data: Float32Array, n: number, limit: number) {
  if (!Number.isInteger(n) || n < 1 || n > limit || n > 2000000 || data.length < n * 16)
    throw Error("coverage");
  const bytes = new Uint8Array(n * 32),
    floats = new Float32Array(bytes.buffer);
  let live = 0;
  for (let i = 0; i < n; i++) {
    const j = i * 16;
    const alpha = byte(255 * sigmoid(data[j + 13]));
    const mag = Math.hypot(data[j + 6], data[j + 7], data[j + 8], data[j + 9]);
    if (!alpha || !Number.isFinite(mag) || mag < 1e-8) continue;
    let valid = true;
    for (let k = 0; k < 3; k++) {
      const p = data[j + k],
        r = Math.exp(data[j + 3 + k]),
        rgb = sigmoid(data[j + 10 + k]);
      if (!(Math.abs(p) <= 1000 && r >= 1e-8 && r <= 100 && Number.isFinite(rgb))) valid = false;
      floats[8 * live + k] = p;
      floats[8 * live + 3 + k] = r;
      bytes[32 * live + 24 + k] = byte(rgb * 255);
    }
    if (!valid) continue;
    bytes[32 * live + 27] = alpha;
    for (let k = 0; k < 4; k++) bytes[32 * live + 28 + k] = byte(128 + (128 * data[j + 6 + k]) / mag);
    live++;
  }
  if (!live) throw Error("coverage");
  const result = live === n ? bytes.buffer : bytes.buffer.slice(0, live * 32);
  validateSplatBytes(result);
  return result;
}
