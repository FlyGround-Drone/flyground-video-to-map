export type Sample = { time: number; sharp: number; movement: number; cut: boolean };

export function score(gray: Uint8Array, width: number, prev?: Uint8Array) {
  let energy = 0,
    diff = 0,
    changed = 0,
    n = 0;
  for (let i = width + 1; i < gray.length - width - 1; i++) {
    if (i % width === 0 || i % width === width - 1) continue;
    const d = prev ? Math.abs(gray[i] - prev[i]) : 0;
    diff += d;
    if (d > 45) changed++;
    energy += (gray[i] * 4 - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width]) ** 2;
    n++;
  }
  return { sharp: energy / n, movement: diff / n, cut: changed / n > 0.63 && diff / n > 65 };
}

// Pick the sharpest image in each motion interval. Always span the selected range.
export function keyframes(samples: Sample[], limit: number) {
  if (samples.length < 8 || samples.some((s) => s.cut)) throw Error("coverage");
  const median = samples.map((s) => s.sharp).sort((a, b) => a - b)[samples.length >> 1];
  const distance = samples.reduce((n, s) => n + Math.min(s.movement, 32), 0);
  if (median < 4 || distance < 10) throw Error("coverage");
  const count = Math.min(limit, Math.max(8, Math.ceil(samples.length / 2)));
  let t = 0;
  const bins: Sample[] = [];
  for (const sample of samples) {
    t += Math.min(sample.movement, 32);
    if (sample.sharp < median * 0.18) continue;
    const idx = Math.min(count - 1, Math.floor((t * count) / distance));
    if (!bins[idx] || bins[idx].sharp < sample.sharp) bins[idx] = sample;
  }
  const picked = bins.filter(Boolean);
  if (
    picked.length < 8 ||
    picked[0].time > samples[Math.floor(samples.length * 0.2)].time ||
    picked.at(-1)!.time < samples[Math.floor(samples.length * 0.8)].time
  )
    throw Error("coverage");
  return picked;
}
export function clipRange(duration: number, start: number, seconds: number, limit: number) {
  if (
    ![duration, start, seconds].every(Number.isFinite) ||
    start < 0 ||
    seconds < 1 ||
    seconds > Math.min(limit, 120) ||
    start + seconds > duration + 0.001
  )
    throw Error("failed");
  return Math.min(600, Math.max(24, Math.ceil(seconds * 6)));
}
