import { describe, expect, it, vi, afterEach } from "vitest";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import type { Frame, Camera } from "splat.js";
import { weights } from "@/modules/studio/reconstruction/weights";
import { assembler, half } from "@/modules/studio/reconstruction/assemble";
import { clipRange, keyframes, score } from "@/modules/studio/reconstruction/selection";
import { plans } from "@/modules/studio/reconstruction/profiles";
import models from "@/modules/studio/reconstruction/models.json";
import { Fusion, normalize, lens, windows } from "@/modules/studio/reconstruction/geometry";
import { encodeSplats } from "@/modules/studio/reconstruction/encode";
import { reviewedDraft, eraseArea } from "@/modules/studio/reconstruction/review";
import { MAX_TRIANGLES, validateMap, validateSplatBytes } from "@flyground/editor/modules/maps/schema";
import { resolveMapGeometry } from "@flyground/editor/modules/maps/geometry";
import { blank } from "@/modules/studio/drafts";
import { course } from "@flyground/editor/modules/studio/project";
import { raceDefinition } from "@flyground/editor/modules/studio/race";

const desktop = plans({ compact: false, fast: true, binding: 1e9 });
describe("local reconstruction budgets", () => {
  it("selects only Small for constrained devices and bounds all decoded frames", () => {
    const low = plans({ compact: true, fast: true, binding: 128 * 1024 * 1024 });
    expect(low.map((p) => p.variant)).toEqual(["small", "small"]);
    expect(desktop.map((p) => p.variant)).toEqual(["small", "base", "base"]);
    expect(desktop.at(-1)?.seconds).toBe(120);
    for (const p of low) expect(p.edge ** 2 * p.frames * 4).toBeLessThanOrEqual(85e6);
    expect(clipRange(250, 123, 120, 120)).toBe(600);
    for (const args of [
      [-1, 2],
      [5, 11],
      [0, 121],
      [NaN, 1],
      [0, 0],
    ])
      expect(() => clipRange(15, args[0], args[1], 120)).toThrow();
  });
  it("checks movement and sharpness before accepting a single continuous shot", () => {
    const staticImage = new Uint8Array(64);
    const cut = score(staticImage, 8, new Uint8Array(64).fill(200));
    expect(cut.cut).toBe(true);
    const samples = Array.from({ length: 36 }, (_, time) => ({
      time,
      movement: 2,
      cut: false,
      sharp: time === 8 ? 1 : 45,
    }));
    const selected = keyframes(samples, 12);
    expect(selected).toHaveLength(12);
    expect(selected.map((s) => s.time)).not.toContain(8);
    expect(() => keyframes([...samples, { time: 36, ...cut }], 12)).toThrow("coverage");
    expect(() =>
      keyframes(
        samples.map((s) => ({ ...s, movement: 0 })),
        12,
      ),
    ).toThrow("coverage");
    expect(() =>
      keyframes(
        samples.map((s) => ({ ...s, sharp: 1 })),
        12,
      ),
    ).toThrow("coverage");
  });
  it("covers every camera, including the last odd view", () => {
    expect(windows(4)).toEqual([0]);
    expect(windows(9)).toEqual([0, 2, 4, 5]);
    expect(windows(240)).toHaveLength(119);
    expect(() => windows(3)).toThrow();
  });
});

describe("model layouts", () => {
  it("rounds FP16 ties to even and handles signs and subnormals", () => {
    const bits = (v: number) => new Uint32Array(Float32Array.of(v).buffer)[0];
    expect(
      [0, -0, 1, -1, 65504, 2 ** -24, 2 ** -25, 1 + 2 ** -11, 1 + 3 * 2 ** -11].map((v) => half(bits(v))),
    ).toEqual([0, 32768, 15360, 48128, 31743, 1, 0, 15360, 15362]);
  });
  it("accepts split tensors without relying on any downloaded offsets", () => {
    const data = new Uint8Array(11);
    const push = assembler({ layout: [[3, 4, 2, 2, 1]], graph: btoa("abc") }, data);
    const input = new Uint8Array(20);
    input.set(new Uint8Array(Float32Array.of(1, 2, 3, 4).buffer), 3);
    for (let i = 0; i < 20; i += 5) push(input.subarray(i, i + 5), i);
    expect([...data]).toEqual([97, 0, 60, 0, 66, 0, 64, 0, 68, 98, 99]);
  });
  for (const variant of ["small", "base"] as const)
    it("pins a complete non-overlapping layout for " + variant, () => {
      const { layout, graph } = JSON.parse(
        gunzipSync(readFileSync("scripts/reconstruction/" + variant + ".json.gz")).toString(),
      );
      let end = 0;
      let bytes = atob(graph).length;
      for (const [from, n, stride, size] of layout) {
        expect(from).toBeGreaterThanOrEqual(end);
        end = from + n * 4;
        if (stride) expect(n % stride).toBe(0);
        bytes += n * size;
      }
      expect(end).toBeLessThanOrEqual(models[variant].sourceBytes);
      expect(bytes).toBe(models[variant].bytes);
      end = 0;
      for (const [, n, , size, at] of layout.sort((a: number[], b: number[]) => a[4] - b[4])) {
        expect(at).toBeGreaterThanOrEqual(end);
        end = at + n * size;
      }
    });
});

describe("geometry and flight", () => {
  const cams: Camera[] = Array.from({ length: 4 }, (_, imgIdx) => ({
    imgIdx,
    R: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    t: [-imgIdx * 0.1, 0, 0],
    f: 80,
    w: 80,
    h: 80,
  }));
  const points = Array.from({ length: 36 }, (_, n) => ({
    X: [(n % 6) * 0.1, Math.floor(n / 6) * 0.1, 4],
    rgb: [0.2, 0.3, 0.4],
  }));
  it("rejects a disconnected path or a camera rotating in place", () => {
    expect(normalize({ cams, points }, 4).cams[0].t.map(Math.abs)).toEqual([0, 0, 0]);
    expect(() => normalize({ cams, points }, 10)).toThrow();
    expect(() => normalize({ cams: cams.map((c) => ({ ...c, t: [0, 0, 0] })), points }, 4)).toThrow();
    const camera = new Float32Array(36).fill(Math.PI / 2);
    expect(lens(camera)).toBeCloseTo(0.5);
  });
  it("uses cross-view support, preserves openings, and rejects isolated depth", () => {
    const frames = cams.map(() => ({ sampleColor: () => [0.5, 0.4, 0.3] }) as unknown as Frame);
    const run = (depth: Float32Array) => {
      const f = new Fusion({ cams, points }, frames, desktop[0]);
      f.add(0, {
        depth,
        edge: 80,
        camera: new Float32Array(36),
        confidence: new Float32Array(4 * 6400).fill(2),
      });
      return f.finish();
    };
    const depth = new Float32Array(4 * 6400).fill(2);
    for (let i = 0; i < depth.length; i++) if (i % 80 >= 32 && i % 80 < 48) depth[i] = 0;
    const result = run(depth);
    expect(result.points.length).toBeLessThanOrEqual(desktop[0].seeds);
    expect(result.surface!.indices.length).toBeLessThanOrEqual(MAX_TRIANGLES * 3);
    const { vertices } = result.surface!;
    for (let i = 0; i < vertices.length; i += 3)
      if (vertices[i] > -0.08 && vertices[i] < 0.38) throw Error("Bridged the opening");
    expect(() => run(new Float32Array(4 * 6400).fill(2, 0, 6400))).toThrow("coverage");
  });
  it("encodes learned scale, opacity and normalized WXYZ in 32 bytes", () => {
    const state = new Float32Array(32);
    state.set([0, 1, 4, 0, Math.log(0.5), 0, 1, 0, 0, 1, 0, 1, -1, 0]);
    const out = encodeSplats(state, 2, 10);
    expect(validateSplatBytes(out)).toBe(1);
    expect(new Float32Array(out)[4]).toBeCloseTo(0.5);
    expect([...new Uint8Array(out).slice(24)]).toEqual([128, 186, 69, 128, 219, 128, 128, 219]);
    expect(() => encodeSplats(state, 2, 1)).toThrow();
    state[0] = NaN;
    expect(() => encodeSplats(state, 1, 2)).toThrow();
  });
  it("shares scale with spawn and colliders, and keeps estimates out of racing until approved", () => {
    const d = blank("local review");
    const p = { x: 1, y: 0, z: 1 },
      t = { scale: 2, rotation: { x: -90, y: 0, z: 0 }, offset: { x: 1, y: 0, z: 0 } };
    const surface = {
      vertices: [1, 0, 1, 1, 0, 2, 2, 0, 1, 8, 0, 9, 8, 0, 10, 9, 0, 9],
      indices: [0, 1, 2, 3, 4, 5],
    };
    d.review = { surface };
    d.manifest.studio.course = course(d.manifest.spawn);
    const corrected = eraseArea(surface, p, 0.01);
    expect(corrected.indices).toEqual([3, 4, 5]);
    expect(surface.indices).toHaveLength(6);
    const visual = reviewedDraft(d, t, p);
    expect(visual.manifest.mesh).toBeUndefined();
    expect(visual.review).toBeUndefined();
    expect(raceDefinition(visual.manifest)).toBe(raceDefinition(d.manifest));
    const approved = reviewedDraft(d, t, p, corrected).manifest;
    validateMap(approved);
    expect(approved.spawn.z).toBeCloseTo(0.18);
    expect(approved.spawn.y).toBeCloseTo(2);
    expect(resolveMapGeometry(approved).mesh?.vertices[0]).toBe(approved.spawn.x);
    expect(raceDefinition(approved)).not.toBe(raceDefinition(visual.manifest));
  });
});

describe("model consent and integrity", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it("never fetches on a cache miss without download consent", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(weights("small", () => {}, false)).rejects.toThrow("modelError");
    expect(request).not.toHaveBeenCalled();
  });
  it("evicts corrupt data without making a silent network retry", async () => {
    const request = vi.fn(),
      evict = vi.fn();
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("caches", {
      open: async () => ({ match: async () => new Response(new Uint8Array(8)), delete: evict }),
    });
    await expect(weights("small", () => {}, false)).rejects.toThrow("modelError");
    expect(evict).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalled();
  });
  it.each(["small", "base"] as const)(
    "requests only the pinned compact %s export after consent, even if it is unavailable",
    async (variant) => {
      const request = vi.fn(async () => new Response(null, { status: 404 }));
      vi.stubGlobal("fetch", request);
      expect(models.revision).toMatch(/^[0-9a-f]{40}$/);
      expect(models[variant].bytes).toBeLessThan(models[variant].sourceBytes);
      await expect(weights(variant, () => {}, true)).rejects.toThrow("modelError");
      expect(request).toHaveBeenCalledExactlyOnceWith(
        `https://huggingface.co/SylvJalb/flyground-da3-web/resolve/${models.revision}/${models[variant].sha256}.onnx`,
        { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" },
      );
    },
  );
});
