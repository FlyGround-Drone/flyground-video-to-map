import { z } from "zod";
import type { Vec3 } from "../maps/contracts";
import { isInterior, worldInfo, storedWorldSchema } from "@/platform/worlds";

const coord = z.number().finite().min(-2100).max(2100),
  size = z.number().finite().min(0.005).max(2000),
  angle = z.number().finite().min(-360).max(360);
export const point = z.object({ x: coord, y: coord, z: coord }).strict();
const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const material = z.object({
  color: hex,
  texture: identifier.optional(),
  repeat: z.number().min(0.1).max(100).optional(),
  turn: angle.optional(),
});
const marker = z.object({ id: identifier, position: point, yaw: angle });
const portal = marker.extend({ width: size, height: size, pitch: angle });
export const courseSchema = z.object({
  start: marker,
  gates: z.array(portal).max(120),
  finish: portal,
  laps: z.number().int().min(1).max(20),
});
export const hullSchema = z
  .object({
    vertices: z.array(z.number().min(-1).max(1)).min(9).max(36000),
    indices: z.array(z.number().int().nonnegative()).min(3).max(36000),
  })
  .strict()
  .refine(
    (m) =>
      m.vertices.length % 3 === 0 &&
      m.indices.length % 3 === 0 &&
      m.indices.every((i) => i < m.vertices.length / 3),
  );
const shape = material
  .extend({
    id: identifier,
    kind: z.enum(["box", "cylinder", "ball", "cone", "asset"]),
    position: point,
    dimensions: z.object({ x: size, y: size, z: size }),
    yaw: angle,
    pitch: angle,
    roll: angle,
    collision: z.enum(["none", "box", "shape", "mesh"]),
    group: identifier.optional(),
    locked: z.boolean().optional(),
    asset: identifier.optional(),
    part: z.number().int().min(0).max(2047).optional(),
    name: z.string().max(80).optional(),
    hull: hullSchema.optional(),
    hullRef: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .superRefine((o, ctx) => {
    const m = o.hull;
    if ((o.kind === "asset" && !o.asset) || (o.collision === "mesh" && !m && !o.hullRef) || (m && o.hullRef))
      ctx.addIssue({ code: "custom", message: "Invalid geometry" });
  });
export const brushes = ["raise", "dig", "smooth", "flatten", "paint"] as const;
const stroke = z.object({
  tool: z.enum(brushes),
  radius: size,
  strength: z.number().min(0.01).max(100),
  level: coord,
  material,
  points: z
    .array(z.tuple([coord, coord]))
    .min(1)
    .max(256),
});
export const projectSchema = z
  .object({
    version: z.literal(3),
    world: storedWorldSchema.optional(),
    removed: z
      .array(z.string().regex(/^-?\d{1,2}\/-?\d{1,2}\/\d{1,5}$/))
      .max(2500)
      .optional(),
    seed: z.number().int().min(0).max(9999999),
    span: z.number().min(10).max(4000),
    relief: z.enum(["flat", "hills", "valley", "mountains", "none"]),
    strokes: z.array(stroke).max(1024),
    objects: z.array(shape).max(2500),
    starts: z.array(marker).min(1).max(32),
    course: courseSchema.optional(),
    atmosphere: z.object({
      hour: z.number().min(0).max(24),
      sky: hex,
      fog: z.number().min(0).max(0.08),
      water: coord.optional(),
    }),
    source: z
      .object({
        id: z.uuid(),
        revision: z.number().int().positive(),
        author: z.string().min(1).max(80),
        license: z.string().max(60),
      })
      .optional(),
    copyable: z.boolean(),
  })
  .strict()
  .superRefine((p, ctx) => {
    const ids = [
      ...p.objects,
      ...p.starts,
      ...(p.course ? [p.course.start, ...p.course.gates, p.course.finish] : []),
    ].map((o) => o.id);
    const scale = p.world ? isInterior(p.world) ? 64 : p.span / 6.25 : p.span > 200 ? 256 : 128;
    const work = p.strokes.reduce(
      (s, b) => s + b.points.length * Math.min((scale + 1) ** 2, ((2 * b.radius * scale) / p.span + 3) ** 2),
      0,
    );
    if (
      (p.world && p.span !== 2 * worldInfo(p.world).half) ||
      (p.removed &&
        (!p.world ||
          new Set(p.removed).size !== p.removed.length ||
          p.removed.some((id) =>
            id
              .split("/")
              .slice(0, 2)
              .some((n) => Math.abs(Number(n)) * 125 > p.span / 2),
          ))) ||
      new Set(ids).size !== ids.length ||
      work > 12_000_000 ||
      p.objects.reduce((s, o) => s + (o.hull?.indices.length ?? 0), 0) > 120000 ||
      p.objects.reduce((s, o) => s + (o.hull?.vertices.length ?? 0), 0) > 360000
    )
      ctx.addIssue({ code: "custom", message: "Project budget exceeded or duplicate objects" });
  });
export type MapProjectV3 = z.infer<typeof projectSchema>;
export type Piece = MapProjectV3["objects"][number];
export type Stroke = MapProjectV3["strokes"][number];
export type Course = z.infer<typeof courseSchema>;
export type Gate = Course["finish"];
export type Marker = Course["start"];
export const pointAt = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const key = () => crypto.randomUUID();
export function project(): MapProjectV3 {
  return {
    version: 3,
    seed: 123,
    span: 120,
    relief: "flat",
    objects: [],
    strokes: [],
    starts: [{ id: key(), position: pointAt(-6, 0, 0.18), yaw: 0 }],
    copyable: false,
    atmosphere: { hour: 15, sky: "#cfe4ee", fog: 0.001 },
  };
}
export function course(position: Vec3): Course {
  const marker = (x: number) => ({
    id: key(),
    position: { ...position, x: position.x + x, z: position.z + 1.5 },
    yaw: 0,
    pitch: 0,
    width: 3,
    height: 3,
  });
  return { start: { id: key(), position, yaw: 0 }, gates: [marker(6)], finish: marker(14), laps: 1 };
}
export const degrees = Math.PI / 180;
export function direction(p: Marker & { pitch?: number }) {
  const a = p.yaw * degrees,
    b = (p.pitch ?? 0) * degrees;
  return pointAt(Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b));
}
export function frame(g: Gate): Piece[] {
  const a = g.yaw * degrees,
    b = g.pitch * degrees;
  const bar = (side: number, up: number, width: number, height: number): Piece => ({
    id: g.id + "-" + side + "-" + up,
    kind: "box",
    color: "#ee7139",
    yaw: g.yaw,
    pitch: g.pitch,
    roll: 0,
    collision: "box",
    dimensions: pointAt(0.14, width, height),
    position: pointAt(
      g.position.x - Math.sin(a) * side - Math.cos(a) * Math.sin(b) * up,
      g.position.y + Math.cos(a) * side - Math.sin(a) * Math.sin(b) * up,
      g.position.z + Math.cos(b) * up,
    ),
  });
  return [-1, 1].flatMap((sign) => [
    bar((sign * (g.width + 0.14)) / 2, 0, 0.14, g.height + 0.28),
    bar(0, (sign * (g.height + 0.14)) / 2, g.width, 0.14),
  ]);
}
export function parts(p: MapProjectV3) {
  return p.course
    ? [
        ...p.objects,
        ...p.course.gates.flatMap(frame),
        ...frame(p.course.finish).map((o) => ({ ...o, color: "#1ba56a" })),
      ]
    : p.objects;
}
