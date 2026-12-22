import type { Vec3, Quat } from "../maps/contracts";
export const clamp = (x: number, low = -1, high = 1) => Math.max(low, Math.min(high, Number.isFinite(x) ? x : 0));
export function rotate(v: Vec3, q: Quat): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return { x: v.x + q.w * tx + q.y * tz - q.z * ty, y: v.y + q.w * ty + q.z * tx - q.x * tz, z: v.z + q.w * tz + q.x * ty - q.y * tx };
}
export function unrotate(v: Vec3, q: Quat): Vec3 { return rotate(v, { x: -q.x, y: -q.y, z: -q.z, w: q.w }); }
export const length = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
export const enuToView = (v: Vec3): [number, number, number] => [v.x, v.z, -v.y];
/** Compose body->ENU with ENU->NED (north=ENU Y, east=ENU X, down=-ENU Z). */
export function enuToNed(q: Quat): Quat {
  const h = Math.SQRT1_2;
  return { w: -h * (q.x + q.y), x: h * (q.w + q.z), y: h * (q.w - q.z), z: h * (q.y - q.x) };
}
