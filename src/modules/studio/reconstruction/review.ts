import { Triangle, Vector3 } from "three";
import { transformPoint } from "@flyground/editor/modules/maps/geometry";
import type { CollisionMesh, MapTransform, Vec3 } from "@flyground/editor/modules/maps/contracts";
import type { Draft } from "@/modules/studio/drafts";

export const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export function eraseArea(mesh: CollisionMesh, point: Vec3, radius: number) {
  const { vertices, indices } = mesh;
  const keep: number[] = [];
  const center = new Vector3(point.x, point.y, point.z);
  const target = new Vector3(),
    face = new Triangle();
  for (let i = 0; i < indices.length; i += 3) {
    face.a.fromArray(vertices, 3 * indices[i]);
    face.b.fromArray(vertices, 3 * indices[i + 1]);
    face.c.fromArray(vertices, 3 * indices[i + 2]);
    // The tapped corner of a broad face can be far from its centroid.
    if (face.closestPointToPoint(center, target).distanceToSquared(center) > radius * radius)
      keep.push(indices[i], indices[i + 1], indices[i + 2]);
  }
  return { vertices, indices: keep };
}
export function reviewedDraft(
  d: Draft,
  t: MapTransform,
  start: Vec3 | undefined,
  surface?: CollisionMesh,
): Draft {
  const first = d.manifest.studio.starts[0];
  const p = start ? transformPoint(start, t) : undefined;
  const spawn = p ? { ...p, z: p.z + 0.18 } : first.position;
  const manifest = {
    ...d.manifest,
    spawn,
    transform: t,
    mesh: surface?.indices.length ? surface : undefined,
    studio: {
      ...d.manifest.studio,
      starts: [{ ...first, position: spawn }, ...d.manifest.studio.starts.slice(1)],
    },
  };
  return { ...d, review: undefined, manifest };
}
