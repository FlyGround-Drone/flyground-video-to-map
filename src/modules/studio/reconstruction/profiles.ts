import type { MapManifest } from "@flyground/editor/modules/maps/contracts";

import models from "./models.json";
export const cacheName = "flyground-da3-v1";
export const cacheKey = (variant: Variant) => "/studio/cached/" + models[variant].sha256;
export type Variant = "small" | "base";
export const profiles = {
  quick: { frames: 48, edge: 512, limit: 300000, iterations: 1800, seeds: 40000 },
  balanced: { frames: 120, edge: 768, limit: 1000000, iterations: 5400, seeds: 95000 },
  detail: { frames: 240, edge: 1024, limit: 2000000, iterations: 12000, seeds: 160000 },
} as const;
export type Quality = keyof typeof profiles;
export type Capacity = { binding: number; compact: boolean; fast: boolean };
export type Plan = {
  quality: Quality;
  variant: Variant;
  frames: number;
  seconds: number;
  edge: number;
  limit: number;
  iterations: number;
  seeds: number;
};
export function plans({ binding, compact, fast }: Capacity): Plan[] {
  return (Object.keys(profiles) as Quality[]).flatMap((quality) => {
    if (quality === "detail" && (compact || !fast || binding < 512e6)) return [];
    const preset = profiles[quality];
    const variant = quality === "quick" || compact ? "small" : "base";
    const frames = Math.min(preset.frames, compact ? 72 : 240);
    const targetBytes = Math.min(binding * 0.8, compact ? 85e6 : fast ? 580e6 : 210e6);
    return [
      {
        ...preset,
        frames,
        quality,
        variant,
        seconds: Math.min(120, frames / 2),
        limit: Math.min(preset.limit, compact ? 400000 : Math.floor(binding / 80)),
        edge: Math.min(preset.edge, Math.floor(Math.sqrt(targetBytes / (4 * frames)))),
      },
    ];
  });
}
export type Surface = NonNullable<MapManifest["mesh"]>;
export type Result = {
  bytes: ArrayBuffer;
  surface?: Surface;
  transform: NonNullable<MapManifest["transform"]>;
};
export type Step =
  | "checking"
  | "downloading"
  | "extracting"
  | "depth"
  | "aligning"
  | "training"
  | "finishing";
export type ScanMessage =
  | { kind: "progress"; step: Step; fraction: number; remaining?: number }
  | { kind: "error"; reason: "coverage" | "modelError" | "gpuError" | "failed" }
  | { kind: "ready" }
  | { kind: "preview" | "result"; result: Result };
export type Packet = { w: number; h: number; pixels: Uint8ClampedArray };
export type ScanRequest =
  | { kind: "prepare"; plan: Plan; consent: boolean }
  | { kind: "start"; frames: Packet[] };
export type Report = (message: ScanMessage, transfer?: Transferable[]) => void;
