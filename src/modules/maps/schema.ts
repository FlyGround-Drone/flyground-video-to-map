import { projectSchema, point } from "../studio/project";
import { z } from "zod";
import { IDENTITY_TRANSFORM, resolveMapGeometry } from "./geometry";
import type { MapManifest } from "../maps/contracts";
export const MAX_SPLATS = 4_000_000;
export const MAX_SCAN_BYTES = MAX_SPLATS * 32;
export const MAX_COLLISION_BYTES = 2_000_000;
export const MAX_TRIANGLES = 12_000;
const coordinate = z.number().finite().min(-1000).max(1000);
export const vectorSchema = z.object({ x: coordinate, y: coordinate, z: coordinate });
const positive = z.number().finite().min(0.001).max(500);
const quaternion = z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite(), w: z.number().finite() }).refine(q => Math.abs(Math.hypot(q.x,q.y,q.z,q.w)-1) < 0.001, "Rotation must be a unit quaternion");
export const meshSchema = z.object({ vertices: z.array(coordinate).min(9).max(MAX_TRIANGLES*9), indices: z.array(z.number().int().nonnegative()).min(3).max(MAX_TRIANGLES*3) }).superRefine((m, ctx) => {
  if (m.vertices.length % 3 || m.indices.length % 3) ctx.addIssue({ code: "custom", message: "Mesh arrays must contain complete triangles and vertices" });
  if (m.indices.some(i => i >= m.vertices.length/3)) ctx.addIssue({ code: "custom", message: "Collision index is outside the vertex array" });
  for(let i=0;i<m.indices.length;i+=3){
    const [a,b,c]=m.indices.slice(i,i+3).map(n=>n*3),v=m.vertices;
    const u=[v[b]-v[a],v[b+1]-v[a+1],v[b+2]-v[a+2]],w=[v[c]-v[a],v[c+1]-v[a+1],v[c+2]-v[a+2]];
    const area=Math.hypot(u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]);
    if(!Number.isFinite(area)||area<=1e-12){ctx.addIssue({code:"custom",message:"Collision triangles must have a non-zero finite area"});break;}
  }
});
export const mapMetadataSchema = z.object({
  studio: projectSchema.optional(),
  version: z.literal(1), id: z.string().regex(/^[a-z0-9-]{1,80}$/), name: z.string().trim().min(1).max(100),
  license: z.string().trim().min(1).max(100), author: z.string().max(100).optional(), description: z.string().max(2000).optional(), coverage: z.string().max(500).optional(),
  units: z.literal("metres"), frame: z.literal("ENU"), spawn: point,
  boxes: z.array(z.object({ id: z.string().max(80), position: vectorSchema, half: z.object({ x: positive, y: positive, z: positive }), color: z.string().regex(/^#[a-fA-F0-9]{6}$/), collision: z.boolean(), rotation: quaternion.optional() })).max(128),
  mesh: meshSchema.optional(),
  softwareMesh: meshSchema.refine(m => m.indices.length <= 2400, "Software preview is limited to 800 triangles").optional(),
  transform: z.object({ scale: z.number().finite().min(0.001).max(100), rotation: vectorSchema, offset: vectorSchema }).default(IDENTITY_TRANSFORM),
  ground: z.object({ height: coordinate, halfSize: z.number().finite().min(1).max(250) }).optional(),
}).superRefine((map, ctx) => {
  const resolved = resolveMapGeometry(map);
  const values = [
    ...resolved.boxes.flatMap((b) => [...Object.values(b.position), ...Object.values(b.half)]),
    ...(resolved.mesh?.vertices ?? []),
    ...(!map.studio ? Object.values(map.spawn) : []),
  ];
  if (values.some(n => !Number.isFinite(n) || Math.abs(n) > 1000)) ctx.addIssue({ code: "custom", message: "Aligned geometry must fit within 1 km of the origin" });
});
export const mapSchema = mapMetadataSchema.refine(map => Boolean(map.studio || map.mesh || map.ground || map.boxes.some(b => b.collision)),
  "Add a collision mesh, box, or ground before flying");
export function validateMap(value: unknown): MapManifest { return mapSchema.parse(value); }
/** This bounded, uncompressed format cannot expand into an unbounded allocation. */
export function validateSplatBytes(bytes: ArrayBuffer): number {
  if (!bytes.byteLength || bytes.byteLength > MAX_SCAN_BYTES || bytes.byteLength % 32) throw new Error("Choose an uncompressed .splat file with 1–4,000,000 splats (at most 128 MB). Export other formats to .splat first.");
  const data = new DataView(bytes);
  for (let i = 0; i < bytes.byteLength; i += 32) {
    for (let axis = 0; axis < 3; axis++) {
      const p = data.getFloat32(i + axis*4, true), s = data.getFloat32(i + 12 + axis*4, true);
      if (!Number.isFinite(p) || Math.abs(p) > 1000 || !Number.isFinite(s) || s <= 0 || s > 100) throw new Error("The scan contains invalid positions or Gaussian scales.");
    }
    if ([28,29,30,31].every(offset => data.getUint8(i+offset) === 128)) throw new Error("The scan contains a zero rotation quaternion.");
  }
  return bytes.byteLength / 32;
}
