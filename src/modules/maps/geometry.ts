import type { MapManifest, MapTransform, Quat, Vec3 } from "../maps/contracts";
import { rotate } from "../sim/math";
export const IDENTITY_TRANSFORM: MapTransform = { scale: 1, rotation: { x: 0, y: 0, z: 0 }, offset: { x: 0, y: 0, z: 0 } };
/** XYZ Euler degrees, matching Three.Euler's XYZ convention. */
export function alignmentQuaternion(transform: MapTransform): Quat {
  const [x, y, z] = [transform.rotation.x, transform.rotation.y, transform.rotation.z].map(v => v * Math.PI / 360);
  const [cx, cy, cz, sx, sy, sz] = [Math.cos(x), Math.cos(y), Math.cos(z), Math.sin(x), Math.sin(y), Math.sin(z)];
  return { x: sx * cy * cz + cx * sy * sz, y: cx * sy * cz - sx * cy * sz, z: cx * cy * sz + sx * sy * cz, w: cx * cy * cz - sx * sy * sz };
}
export function multiplyQuaternion(a: Quat, b: Quat): Quat {
  return { x: a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y, y: a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x, z: a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w, w: a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z };
}
export function transformPoint(point: Vec3, transform: MapTransform): Vec3 {
  const v = rotate(point, alignmentQuaternion(transform));
  return { x: v.x * transform.scale + transform.offset.x, y: v.y * transform.scale + transform.offset.y, z: v.z * transform.scale + transform.offset.z };
}
export function resolveMapGeometry(map: MapManifest): MapManifest {
  const t = map.transform ?? IDENTITY_TRANSFORM, q = alignmentQuaternion(t);
  const boxes = map.boxes.map(b => ({ ...b, position: transformPoint(b.position, t), half: { x: b.half.x*t.scale, y: b.half.y*t.scale, z: b.half.z*t.scale }, rotation: multiplyQuaternion(q, b.rotation ?? { x: 0, y: 0, z: 0, w: 1 }) }));
  if (map.ground) boxes.push({ id: "alignment-ground", position: { x: 0, y: 0, z: map.ground.height - 0.1 }, half: { x: map.ground.halfSize, y: map.ground.halfSize, z: 0.1 }, color: "#93a18c", collision: true, rotation: { x: 0, y: 0, z: 0, w: 1 } });
  let mesh = map.mesh;
  if (mesh) {
    const vertices: number[] = [];
    for (let i = 0; i < mesh.vertices.length; i += 3) {
      const v = transformPoint({ x: mesh.vertices[i], y: mesh.vertices[i+1], z: mesh.vertices[i+2] }, t);
      vertices.push(v.x, v.y, v.z);
    }
    mesh = { vertices, indices: mesh.indices };
  }
  return { ...map, boxes, mesh, ground: undefined, transform: undefined };
}
