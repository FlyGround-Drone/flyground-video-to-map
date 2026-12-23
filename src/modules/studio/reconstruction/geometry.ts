import { Matrix3, Vector3 } from "three";
import type { Camera, CloudPoint, Frame, Reconstruction } from "splat.js";
import type { Prediction } from "./model";
import type { Plan, Surface } from "./profiles";
import { MAX_TRIANGLES, meshSchema } from "@flyground/editor/modules/maps/schema";

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];
const vec = (v: number[]) => new Vector3().fromArray(v);
const rotation = (c: Camera) => new Matrix3().fromArray(c.R).transpose();
const center = (c: Camera) => vec(c.t).negate().applyMatrix3(rotation(c).transpose());

export function windows(n: number) {
  if (n < 4) throw Error("coverage");
  const offsets = [0];
  while (offsets.at(-1)! + 4 < n) offsets.push(Math.min(n - 4, offsets.at(-1)! + 2));
  return offsets;
}

// Use a single world origin and a provisional scale. Depth is relative until calibrated.
export function normalize(recon: Reconstruction, count: number) {
  const cams = recon.cams.slice().sort((a, b) => a.imgIdx - b.imgIdx);
  if (
    cams.length < Math.max(4, count * 0.65) ||
    cams[0].imgIdx > count * 0.2 ||
    cams.at(-1)!.imgIdx < count * 0.8 - 1 ||
    recon.points.length < 24 ||
    cams.some((c, i) => !Number.isFinite(c.f) || c.f <= 0 || (i > 0 && c.imgIdx - cams[i - 1].imgIdx > 4))
  )
    throw Error("coverage");
  const r = rotation(cams[0]),
    origin = center(cams[0]);
  const lengths = recon.points
    .map((p) => vec(p.X).distanceTo(origin))
    .filter((x) => x > 0 && Number.isFinite(x));
  const scale = 4 / median(lengths);
  const toLocal = (v: Vector3) => v.sub(origin).applyMatrix3(r).multiplyScalar(scale);
  if (!Number.isFinite(scale) || !cams.some((c) => toLocal(center(c)).length() > 0.02))
    throw Error("coverage");
  const inv = r.clone().transpose();
  return {
    cams: cams.map((c) => {
      const a = rotation(c).multiply(inv),
        t = toLocal(center(c)).applyMatrix3(a).negate();
      return { ...c, R: a.transpose().toArray(), t: t.toArray() };
    }),
    points: recon.points.map((p) => ({ ...p, X: toLocal(vec(p.X)).toArray() })),
  };
}

export function lens(camera: Float32Array) {
  const fx: number[] = [];
  for (let i = 8; i < 36; i += 9)
    if (camera[i] > 0.15 && camera[i] < 2.9) fx.push(0.5 / Math.tan(camera[i] / 2));
  if (!fx.length) throw Error("coverage");
  return median(fx);
}

function cameraPoint(c: Camera, p: number[]) {
  const [x, y, z] = p,
    r = c.R;
  return [
    r[0] * x + r[1] * y + r[2] * z + c.t[0],
    r[3] * x + r[4] * y + r[5] * z + c.t[1],
    r[6] * x + r[7] * y + r[8] * z + c.t[2],
  ];
}
function pixel(c: Camera, p: number[], edge: number) {
  const [x, y, z] = p;
  const u = Math.floor((((x * c.f) / z + (c.cx ?? c.w / 2)) * edge) / c.w),
    v = Math.floor((((y * (c.fy ?? c.f)) / z + (c.cy ?? c.h / 2)) * edge) / c.h);
  return z > 0 && u >= 0 && u < edge && v >= 0 && v < edge ? v * edge + u : -1;
}

export class Fusion {
  private readonly points = new Map<string, CloudPoint>();
  private readonly mesh: Surface = { vertices: [], indices: [] };
  private readonly seen = new Set<number>();
  private readonly cells = new Set<string>();
  constructor(
    private readonly scene: Reconstruction,
    private readonly frames: Frame[],
    private readonly plan: Plan,
  ) {}

  // Each overlapping four-view window has its own unit system. Register to the
  // globally bundle-adjusted cameras using sparse depth anchors and baselines.
  add(offset: number, { depth, confidence, camera, edge }: Prediction) {
    const cams = this.scene.cams.slice(offset, offset + 4),
      area = edge * edge;
    const ratios: number[] = [],
      baselines: number[] = [];
    const predicted = cams.map((_, i) => vec(Array.from(camera.subarray(i * 9, i * 9 + 3))));
    for (const [i, c] of cams.entries()) {
      for (let j = 0; j < i; j++) {
        const d = predicted[i].distanceTo(predicted[j]);
        if (d > 1e-4) baselines.push(center(c).distanceTo(center(cams[j])) / d);
      }
      for (
        let n = 0;
        n < this.scene.points.length;
        n += Math.max(1, Math.floor(this.scene.points.length / 2048))
      ) {
        const p = cameraPoint(c, this.scene.points[n].X),
          idx = pixel(c, p, edge);
        if (idx < 0) continue;
        const value = p[2] / depth[i * area + idx];
        if (Number.isFinite(value) && value > 0) ratios.push(value);
      }
    }
    const scale = ratios.length >= 12 ? median(ratios) : median(baselines);
    if (!(scale > 0 && Number.isFinite(scale))) throw Error("coverage");
    const cutoffs = cams.map((_, i) => {
      const values = [];
      for (let j = 0; j < area; j += 79) values.push(confidence[i * area + j]);
      return values.sort((a, b) => a - b)[Math.floor(values.length * 0.25)];
    });
    for (const [i, c] of cams.entries()) {
      if (this.seen.has(c.imgIdx)) continue;
      this.seen.add(c.imgIdx);
      const origin = center(c),
        inv = rotation(c).transpose();
      const sample = (x: number, y: number) => {
        const idx = i * area + y * edge + x;
        const d = depth[idx],
          z = d * scale;
        if (!(z > 0.01 && z < 500 && confidence[idx] >= cutoffs[i])) return;
        for (const delta of [-1, 1, -edge, edge]) if (Math.abs(depth[idx + delta] - d) > d * 0.08) return;
        const u = ((x + 0.5) * c.w) / edge,
          v = ((y + 0.5) * c.h) / edge;
        const p = new Vector3(
          ((u - (c.cx ?? c.w / 2)) * z) / c.f,
          ((v - (c.cy ?? c.h / 2)) * z) / (c.fy ?? c.f),
          z,
        )
          .applyMatrix3(inv)
          .add(origin)
          .toArray();
        let votes = 0;
        for (let j = 0; j < 4; j++) {
          if (j === i) continue;
          const q = cameraPoint(cams[j], p),
            at = pixel(cams[j], q, edge);
          if (
            at >= 0 &&
            confidence[j * area + at] >= cutoffs[j] &&
            Math.abs(q[2] - depth[j * area + at] * scale) < q[2] * 0.055
          )
            votes++;
        }
        if (votes < 2) return;
        return { p, u, v, d };
      };
      const budget = Math.floor(this.plan.seeds / this.scene.cams.length);
      const stride = Math.max(2, Math.floor(edge / Math.sqrt(budget * 2.7)));
      const frame = this.frames[c.imgIdx];
      const before = this.points.size;
      // Interleave rows to cover the full view even when the point budget fills.
      const rows = Math.floor((edge - 2) / stride);
      for (let row = 0; row < rows; row++) {
        const y = 1 + ((row % 2) * Math.ceil(rows / 2) + Math.floor(row / 2)) * stride;
        for (let x = 1; x < edge - 1; x += stride) {
          if (this.points.size - before >= budget) break;
          const hit = sample(x, y);
          if (!hit) continue;
          const key = hit.p.map((n) => Math.round(n * 72)).join(",");
          const rgb = frame.sampleColor(hit.u, hit.v);
          if (!rgb.every((n) => n >= 0 && n <= 1)) continue;
          let consistent = 0;
          for (const other of cams) {
            if (other === c) continue;
            const [a, b, z] = cameraPoint(other, hit.p);
            const u = (other.f * a) / z + (other.cx ?? other.w / 2),
              v = ((other.fy ?? other.f) * b) / z + (other.cy ?? other.h / 2);
            if (z <= 0 || u < 1 || v < 1 || u >= other.w - 1 || v >= other.h - 1) continue;
            const color = this.frames[other.imgIdx].sampleColor(u, v);
            if (rgb.every((value, i) => Math.abs(value - color[i]) < 0.08)) consistent++;
          }
          if (consistent >= 2) this.points.set(key, { X: hit.p, rgb });
        }
      }
      // Local image triangles only. Require support on the edges and inside
      // each cell so that missing data does not silently close openings.
      // Reserve both triangles of each cell for every registered view. A long
      // scan must not spend the entire collision budget near the start.
      const grid = Math.min(34, Math.floor(Math.sqrt(MAX_TRIANGLES / (2 * this.scene.cams.length))));
      const step = (edge - 3) / grid;
      const at = (x: number, y: number) => sample(1 + Math.round(x * step), 1 + Math.round(y * step));
      const nodes = Array.from({ length: grid + 1 }, (_, y) =>
        Array.from({ length: grid + 1 }, (_, x) => at(x, y)),
      );
      for (let y = 0; y < grid; y++)
        for (let x = 0; x < grid; x++) {
          if (this.mesh.indices.length >= 3 * MAX_TRIANGLES) break;
          const a = nodes[y][x],
            b = nodes[y][x + 1],
            d = nodes[y + 1][x],
            e = nodes[y + 1][x + 1];
          if (!a || !b || !d || !e) continue;
          const m = at(x + 0.5, y + 0.5);
          if (
            !m ||
            [a, b, d, e, at(x + 0.5, y), at(x, y + 0.5), at(x + 1, y + 0.5), at(x + 0.5, y + 1)].some(
              (h) => !h || Math.abs(h.d - m.d) > m.d * 0.1,
            )
          )
            continue;
          const key = m.p.map((n) => Math.round(n * 15)).join(",");
          if (this.cells.has(key)) continue;
          this.cells.add(key);
          const k = this.mesh.vertices.length / 3;
          this.mesh.vertices.push(...a.p, ...b.p, ...d.p, ...e.p);
          this.mesh.indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
    }
  }
  finish() {
    if (this.points.size < 24) throw Error("coverage");
    // Preserve the measured tie points. A dense set of nearly identical neighbours
    // shrinks the trainer's nearest-neighbour radii and can erase fine detail.
    const cap = Math.floor(this.plan.seeds / 3);
    function subset<T>(source: T[], count: number) {
      if (source.length <= count) return source;
      return Array.from({ length: count }, (_, i) => source[Math.floor((i * source.length) / count)]);
    }
    const measured = subset(this.scene.points, Math.floor(cap * 0.9));
    const proposals = subset(
      [...this.points.values()],
      Math.min(cap - measured.length, Math.max(180, Math.floor(measured.length / 4))),
    );
    const points = [...measured, ...proposals];
    const surface = meshSchema.safeParse(this.mesh);
    return { points, surface: surface.success ? surface.data : undefined };
  }
}
