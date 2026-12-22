declare module "splat.js" {
  export type CloudPoint = { X: number[]; rgb: number[] };
  export type Camera = {
    imgIdx: number;
    R: number[];
    t: number[];
    f: number;
    fy?: number;
    cx?: number;
    cy?: number;
    w: number;
    h: number;
  };
  export type Frame = {
    fw: number;
    fh: number;
    tw: number;
    th: number;
    rgb: Float32Array;
    sampleColor: (x: number, y: number) => number[];
  };
  export type Reconstruction = { cams: Camera[]; points: CloudPoint[] };
  export function processSource(
    src: OffscreenCanvas,
    w: number,
    h: number,
    name: string,
    cap: number,
    opts: { featMaxDim: number },
  ): Frame;
  export function camPosition(c: Camera): number[];
  export function bakeOpacityCompensation(
    data: Float32Array,
    n: number,
    f: number,
    positions: Float32Array,
    dilate: number,
  ): Float32Array;
  export function createSession(opts: Record<string, unknown>): {
    useFrames(frames: Frame[]): void;
    solve(options: Record<string, unknown>): Promise<Reconstruction>;
    useReconstruction(data: Reconstruction): Reconstruction;
    seed(): Promise<unknown>;
    exportRawState(): Promise<{ data: Float32Array; n: number }>;
    dispose(): void;
    trainer: {
      stepOnce(): void;
      refine(): Promise<unknown>;
      iter: number;
      dilate: number;
      device: { queue: { onSubmittedWorkDone(): Promise<void> }; lost: Promise<unknown> };
    };
  };
}
