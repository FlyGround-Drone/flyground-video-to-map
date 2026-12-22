import * as ort from "onnxruntime-web/webgpu";
import models from "./models.json";
import type { Packet, Report, Variant } from "./profiles";

import { weights } from "./weights";

export type Prediction = {
  depth: Float32Array;
  confidence: Float32Array;
  camera: Float32Array;
  edge: number;
};

export async function prepare(variant: Variant, report: Report, consent: boolean) {
  const data = await weights(variant, report, consent).catch(() => {
    throw Error("modelError");
  });
  report({ kind: "progress", step: "checking", fraction: 0.5 });
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL("/studio/", self.location.origin).href;
  const session = await ort.InferenceSession.create(data, { executionProviders: ["webgpu"] });
  const edge = models[variant].edge,
    area = edge * edge;
  const canvas = new OffscreenCanvas(edge, edge),
    ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const input = new Float32Array(12 * area);
  async function infer(frames?: Packet[]): Promise<Prediction> {
    for (let i = 0; i < 4; i++) {
      if (!frames) break;
      const { pixels, w, h } = frames[i];
      const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(pixels), w, h));
      try {
        ctx.drawImage(bitmap, 0, 0, edge, edge);
      } finally {
        bitmap.close();
      }
      const rgb = ctx.getImageData(0, 0, edge, edge).data;
      const off = i * 3 * area;
      for (let j = 0; j < area; j++) {
        input[off + j] = (rgb[j * 4] / 255 - 0.485) / 0.229;
        input[off + area + j] = (rgb[j * 4 + 1] / 255 - 0.456) / 0.224;
        input[off + area * 2 + j] = (rgb[j * 4 + 2] / 255 - 0.406) / 0.225;
      }
    }
    const images = new ort.Tensor("float32", input, [1, 4, 3, edge, edge]);
    try {
      const values = await session.run({ images });
      try {
        const read = (key: string, count: number) => {
          const a = values[key].data;
          if (!(a instanceof Float32Array) || a.length !== count || !a.every(Number.isFinite))
            throw Error("gpuError");
          return a.slice();
        };
        return {
          edge,
          depth: read("depth", 4 * area),
          confidence: read("confidence", 4 * area),
          camera: read("camera", 36),
        };
      } finally {
        for (const t of Object.values(values)) t.dispose();
      }
    } finally {
      images.dispose();
    }
  }
  try {
    await infer();
    return { infer, dispose: () => session.release() };
  } catch (error) {
    await session.release();
    throw error;
  }
}
