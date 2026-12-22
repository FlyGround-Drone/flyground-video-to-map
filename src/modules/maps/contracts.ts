export type Vec3 = { x: number; y: number; z: number };
export type Quat = Vec3 & { w: number };
export interface ArenaBox { id: string; position: Vec3; half: Vec3; color: string; collision: boolean; rotation?: Quat }
export interface CollisionMesh { vertices: number[]; indices: number[] }
/** Source coordinates -> ENU. The very same transform is applied to scan and collisions. */
export interface MapTransform { scale: number; rotation: Vec3; offset: Vec3 }
export interface MapManifest {
  studio?: import("../studio/project").MapProjectV3;
  version: 1; id: string; name: string; license: string; units: "metres"; frame: "ENU";
  spawn: Vec3; boxes: ArenaBox[]; mesh?: CollisionMesh; softwareMesh?: CollisionMesh; transform?: MapTransform;
  ground?: { height: number; halfSize: number };
  author?: string; description?: string; coverage?: string;
}
export type MapFileKind = "model" | "scan" | "library" | "audio" | "cover" | "collision";
