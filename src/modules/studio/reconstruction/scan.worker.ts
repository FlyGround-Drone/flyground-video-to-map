/// <reference lib="webworker" />
import { image, corrected, engine, train } from "./training";
import { prepare } from "./model";
import { Fusion, lens, normalize, windows } from "./geometry";
import { encodeSplats } from "./encode";
import type { Packet, Plan, Report, ScanRequest } from "./profiles";

const channel = self as unknown as DedicatedWorkerGlobalScope;
const report: Report = (message, transfer = []) => channel.postMessage(message, transfer);

let inference: Awaited<ReturnType<typeof prepare>> | undefined;
let plan: Plan;

async function testTrainer() {
  const s = engine(512, 4, 256);
  try {
    s.useFrames(
      [0, 1, 2, 3].map((i) =>
        image({ w: 96, h: 96, pixels: new Uint8ClampedArray(96 * 96 * 4).fill(180) }, i),
      ),
    );
    s.useReconstruction({
      cams: [0, 1, 2, 3].map((imgIdx) => ({
        imgIdx,
        R: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        t: [imgIdx * 0.02, 0, 0],
        w: 96,
        h: 96,
        f: 68,
      })),
      points: Array.from({ length: 80 }, (_, i) => ({
        X: [(i % 8) * 0.1 - 0.4, Math.floor(i / 8) * 0.1 - 0.5, 2 + (i % 3) * 0.15],
        rgb: [0.45, 0.5, 0.5],
      })),
    });
    await s.seed();
    s.trainer.stepOnce();
    const { data, n } = await s.exportRawState();
    encodeSplats(data, n, 512);
  } finally {
    s.dispose();
  }
}

async function processFrames(packets: Packet[]) {
  if (!inference || packets.length < 8 || packets.length > plan.frames) throw Error("coverage");
  const ai = inference;
  inference = undefined;
  const s = engine(plan.limit, plan.iterations, plan.seeds);
  let released = false;
  try {
    const first = await ai.infer(packets.slice(0, 4));
    const frames = packets.map(image);
    packets.length = 0;
    s.useFrames(frames);
    report({ kind: "progress", step: "aligning", fraction: 0 });
    const prior = lens(first.camera) * frames[0].fw;
    let last = 0;
    const sparse = await s
      .solve({
        focalPrior: prior,
        siftFeats: plan.variant === "small" ? 2500 : 4800,
        siftFirstOctave: 0,
        refineAspect: false,
        onEvent: ({ done, total }: { done: number; total: number }) => {
          if (performance.now() - last < 200) return;
          last = performance.now();
          if (total > 0 && Number.isFinite(done))
            report({ kind: "progress", step: "aligning", fraction: Math.min(1, done / total) });
        },
      })
      .catch(() => {
        throw Error("coverage");
      });
    for (const c of sparse.cams) {
      c.w = frames[c.imgIdx].fw;
      c.h = frames[c.imgIdx].fh;
    }
    const scene = normalize(sparse, frames.length);
    const fusion = new Fusion(scene, frames, plan);
    const offsets = windows(scene.cams.length);
    for (const [i, offset] of offsets.entries()) {
      const batch = scene.cams.slice(offset, offset + 4).map((c) => corrected(frames[c.imgIdx]));
      fusion.add(offset, await ai.infer(batch));
      report({ kind: "progress", step: "depth", fraction: (i + 1) / offsets.length });
    }
    const { points, surface } = fusion.finish();
    await ai.dispose();
    released = true;
    await train(s, { cams: scene.cams, points }, plan, report, surface);
  } finally {
    s.dispose();
    if (!released) await ai.dispose();
  }
}

channel.onmessage = async ({ data }: MessageEvent<ScanRequest>) => {
  try {
    if (data.kind === "prepare") {
      plan = data.plan;
      await testTrainer();
      inference = await prepare(plan.variant, report, data.consent);
      report({ kind: "ready" });
    } else await processFrames(data.frames);
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    console.warn("Local reconstruction stopped", code.slice(0, 200));
    report({ kind: "error", reason: code === "coverage" || code === "modelError" ? code : "gpuError" });
  }
};
