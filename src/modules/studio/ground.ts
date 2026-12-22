import { isInterior, height, STEP, nearby, scenery } from "@/platform/worlds";
import { type MapProjectV3 } from "./project";
export { nearby, scenery };
export function noise(x: number, y: number) {
  let n = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
// Each block owns its vertices, including one shared border. Identical sample
// positions, heights and triangle diagonals are used for visuals and contact.
export function grid(p: MapProjectV3) {
  const n = p.world ? isInterior(p.world) ? 64 : Math.round(p.span / STEP) : p.span > 200 ? 256 : 128,
    step = p.span / n,
    side = n + 1;
  const levels = new Float32Array(side ** 2),
    paints = new Uint16Array(side ** 2);
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const u = i / n - 0.5,
        v = j / n - 0.5;
      let z = 0;
      if (p.world) z = height(p.world, u * p.span, v * p.span);
      else if (p.relief !== "flat" && p.relief !== "none") {
        const wave =
          Math.sin(p.seed + u * 18) * Math.cos(14 * v + p.seed / 5) +
          0.28 * Math.cos(23 * u + 26 * v + p.seed);
        z =
          p.span *
          (p.relief === "valley"
            ? 0.5 * (u + 0.08 * Math.sin(v * 7)) ** 2 * (1 + 0.45 * wave)
            : p.relief === "hills"
              ? 0.025 * wave
              : 0.084 * wave + 0.012 * Math.sin(52 * u + 70 * v));
      }
      levels[j * side + i] = z;
    }
  const clamp = (a: number) => Math.max(0, Math.min(n, a));
  for (let k = 0; k < p.strokes.length; k++) {
    const stroke = p.strokes[k],
      radius = Math.max(stroke.radius / step, 0.8);
    for (const [x, y] of stroke.points) {
      const cx = x / step + n / 2,
        cy = y / step + n / 2;
      for (let j = clamp(Math.floor(cy - radius)); j <= clamp(Math.ceil(cy + radius)); j++)
        for (let i = clamp(Math.floor(cx - radius)); i <= clamp(Math.ceil(cx + radius)); i++) {
          const d = Math.hypot(i - cx, j - cy) / radius;
          if (d > 1) continue;
          const at = j * side + i,
            v = levels[at],
            amount = (1 - d * d) ** 2 * stroke.strength;
          const smooth =
            (levels[at + Number(i < n)] +
              levels[at - Number(i > 0)] +
              levels[at + (j < n ? side : 0)] +
              levels[at - (j ? side : 0)]) /
            4;
          if (stroke.tool === "paint") paints[at] = k + 1;
          else
            levels[at] = Math.max(
              -90,
              Math.min(
                1000,
                stroke.tool === "raise"
                  ? v + amount
                  : stroke.tool === "dig"
                    ? v - amount
                    : v + ((stroke.tool === "smooth" ? smooth : stroke.level) - v) * Math.min(1, amount),
              ),
            );
        }
    }
  }
  function at(x: number, y: number) {
    const u = clamp(x / step + n / 2),
      v = clamp(y / step + n / 2),
      i = Math.min(n - 1, Math.floor(u)),
      j = Math.min(n - 1, Math.floor(v)),
      a = u - i,
      b = v - j,
      t = j * side + i;
    return (
      levels[t] * (1 - Math.max(a, b)) +
      levels[t + side + 1] * Math.min(a, b) +
      (a > b ? levels[t + 1] * (a - b) : levels[t + side] * (b - a))
    );
  }
  return { levels, paints, n, side, step, at };
}
export type Grid = ReturnType<typeof grid>;
export function blocks(g: Grid, coarse = false) {
  const result = [],
    stride = coarse ? Math.max(1, g.n / 32) : 1,
    block = coarse ? g.n : 64;
  for (let y = 0; y < g.n; y += block)
    for (let x = 0; x < g.n; x += block) {
      const cells = block / stride,
        vertices = new Float32Array((cells + 1) ** 2 * 3),
        indices = new Uint32Array(cells * cells * 6),
        samples: number[] = [];
      let t = 0;
      for (let j = 0; j <= cells; j++)
        for (let i = 0; i <= cells; i++) {
          const u = x + i * stride,
            v = y + j * stride,
            a = j * (cells + 1) + i,
            s = v * g.side + u;
          vertices.set([(u - g.n / 2) * g.step, (v - g.n / 2) * g.step, g.levels[s]], a * 3);
          samples.push(s);
          if (i < cells && j < cells) {
            indices.set([a, a + 1, a + cells + 2, a, a + cells + 2, a + cells + 1], t);
            t += 6;
          }
        }
      result.push({ vertices, indices, samples });
    }
  return result;
}
export function distribute(seed: number, count: number, radius: number) {
  return Array.from({ length: count }, (_, i) => {
    const a = noise(seed, i) * 2 * Math.PI,
      r = Math.sqrt(noise(i, seed + 7)) * radius;
    return { x: r * Math.cos(a), y: r * Math.sin(a), yaw: Math.round(noise(seed + 1, i + 5) * 360) };
  });
}
