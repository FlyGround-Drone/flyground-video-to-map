import {
  bakeOpacityCompensation,
  camPosition,
  createSession,
  processSource,
  type Frame,
  type Reconstruction,
} from "splat.js";
import { encodeSplats } from "./encode";
import type { Packet, Plan, Report, Surface } from "./profiles";
type Session = ReturnType<typeof createSession>;
export function image({ pixels, w, h }: Packet, i: number) {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), w, h), 0, 0);
  return processSource(canvas, w, h, "frame-" + i, Math.max(w, h), { featMaxDim: Math.max(w, h) });
}
export function corrected(frame: Frame): Packet {
  const { tw: w, th: h, rgb } = frame,
    pixels = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let j = 0; j < 3; j++) pixels[4 * i + j] = rgb[i * 3 + j] * 255;
    pixels[4 * i + 3] = 255;
  }
  return { pixels, w, h };
}
export function engine(limit: number, iterations: number, seeds: number) {
  return createSession({
    lowMem: true,
    maskTraining: false,
    initTarget: seeds,
    maxIters: iterations,
    maxViewW: 96,
    maxViewH: 96,
    trainer: { shDeg: 0, maxSplats: limit, entriesCap: Math.max(65536, limit * 16), capMult: 6 },
  });
}
export async function train(
  s: Session,
  scene: Reconstruction,
  plan: Plan,
  report: Report,
  surface?: Surface,
) {
  const { iterations, limit } = plan;
  const positions = new Float32Array(scene.cams.flatMap(camPosition));
  const snapshot = async (kind: "preview" | "result") => {
    const { data, n } = await s.exportRawState();
    const bytes = encodeSplats(
      bakeOpacityCompensation(data, n, scene.cams[0].f, positions, s.trainer.dilate),
      n,
      limit,
    );
    const transform = { rotation: { x: -90, y: 0, z: 0 }, offset: { x: 0, y: 0, z: 1.6 }, scale: 1 };
    report({ kind, result: { bytes, surface, transform } }, [bytes]);
  };
  s.useReconstruction(scene);
  await s.seed();
  let lost = false;
  void s.trainer.device.lost.then(() => {
    lost = true;
  });
  const start = performance.now();
  let lastProgress = 0,
    preview = 0;
  for (let i = 0; i < iterations; i += 12) {
    for (let j = i; j < Math.min(i + 12, iterations); j++) s.trainer.stepOnce();
    await s.trainer.device.queue.onSubmittedWorkDone();
    if (lost) throw Error("gpuError");
    const step = s.trainer.iter;
    if (step % 600 === 0 && step < iterations * 0.9) await s.trainer.refine();
    const elapsed = performance.now() - start;
    if (elapsed - lastProgress > 300 || !lastProgress) {
      report({
        kind: "progress",
        step: "training",
        fraction: step / iterations,
        remaining: (elapsed * (iterations - step)) / step / 1000,
      });
      lastProgress = elapsed;
    }
    if ((!preview && step >= 120) || (preview === 1 && step >= iterations * 0.55)) {
      await snapshot("preview");
      preview++;
    }
  }
  report({ kind: "progress", step: "finishing", fraction: 1 });
  await snapshot("result");
}
