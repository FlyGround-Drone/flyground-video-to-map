import type { Vec3, MapManifest } from "../maps/contracts";
import { scenery } from "./ground";
import { type MapProjectV3, type Piece, degrees, direction, type Course, type Gate } from "./project";

export function crossing(g: Gate, a: Vec3, b: Vec3) {
  const n = direction(g),
    p = g.position;
  const distance = (v: Vec3) => (v.x - p.x) * n.x + (v.y - p.y) * n.y + (v.z - p.z) * n.z;
  const start = distance(a),
    end = distance(b);
  if (start >= 0 || end < 0) return;
  const t = -start / (end - start),
    x = a.x + (b.x - a.x) * t - p.x,
    y = a.y + (b.y - a.y) * t - p.y,
    z = a.z + (b.z - a.z) * t - p.z;
  const yaw = g.yaw * degrees,
    tilt = g.pitch * degrees;
  const side = y * Math.cos(yaw) - x * Math.sin(yaw),
    up = z * Math.cos(tilt) - (x * Math.cos(yaw) + y * Math.sin(yaw)) * Math.sin(tilt);
  if (Math.abs(side) < g.width / 2 && Math.abs(up) < g.height / 2) return t;
}
export type Progress = {
  phase: "ready" | "countdown" | "running" | "finished";
  remaining: number;
  elapsed: number;
  splits: number[];
  eligible: boolean;
};
export const initialRace = (): Progress => ({
  phase: "ready",
  remaining: 3000,
  elapsed: 0,
  splits: [],
  eligible: true,
});
export function nextGate(c: Course, n: number) {
  return c.gates[n % (c.gates.length + 1)] ?? c.finish;
}
export class Race {
  state = initialRace();
  constructor(readonly course: Course) {}
  tick(a: Vec3, b: Vec3) {
    const s = this.state;
    if (s.phase !== "running") return;
    s.elapsed++;
    const t = crossing(nextGate(this.course, s.splits.length), a, b);
    if (t === undefined) return;
    s.splits.push(s.elapsed);
    if (s.splits.length === this.course.laps * (this.course.gates.length + 1)) s.phase = "finished";
  }
}
// Count additions and removals by geometry. Taking a building out of a
// procedural tile to recolour it produces one of each and cancels out.
function obstacleChanges(p: MapProjectV3) {
  const counts = new Map<string, number>();
  const record = (o: Piece, n: number) => {
    if (o.collision === "none") return;
    const geometry = JSON.stringify([
      o.kind,
      o.position,
      o.dimensions,
      o.yaw,
      o.pitch,
      o.roll,
      o.collision,
      o.collision === "mesh" ? (o.hullRef ?? o.hull) : null,
    ]);
    counts.set(geometry, (counts.get(geometry) ?? 0) + n);
  };
  p.objects.forEach((o) => record(o, 1));
  if (p.removed?.length) {
    const removed = new Set(p.removed);
    const tiles = new Set(p.removed.map((id) => id.slice(0, id.lastIndexOf("/"))));
    for (const tile of tiles) {
      for (const o of scenery({ ...p, removed: undefined }, tile)) {
        if (removed.has(o.id)) record(o, -1);
      }
    }
  }
  return [...counts].filter(([, n]) => n !== 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
// Only values affecting flight or the required route are part of the competition.
// Normalize parsed Zod fields, never hash the order of object keys from jsonb.
export function raceDefinition(m: MapManifest, collisionHash?: string) {
  const p = m.studio;
  if (!p?.course) return;
  const gate = (g: Gate) => [g.position, g.yaw, g.pitch, g.width, g.height];
  const c = p.course;
  return JSON.stringify([
    1,
    p.world,
    p.span,
    p.relief,
    p.seed,
    p.atmosphere.water,
    p.strokes.filter((s) => s.tool !== "paint").map((s) => [s.tool, s.radius, s.strength, s.level, s.points]),
    obstacleChanges(p),
    m.ground,
    m.boxes.filter((b) => b.collision).map((b) => [b.position, b.half, b.rotation]),
    m.mesh ?? collisionHash,
    m.mesh || collisionHash || m.boxes.some((b) => b.collision) ? m.transform : null,
    c.start.position,
    c.start.yaw,
    c.gates.map(gate),
    gate(c.finish),
    c.laps,
  ]);
}
export function coherent(course: Course, r: { elapsed: number; splits: number[]; gates: string[] }) {
  const count = (course.gates.length + 1) * course.laps;
  if (r.splits.length !== count || r.gates.length !== count || r.splits.at(-1) !== r.elapsed) return false;
  return r.splits.every((ms, i) => {
    const gate = nextGate(course, i),
      a = i ? nextGate(course, i - 1).position : course.start.position,
      b = gate.position;
    const previous = i ? nextGate(course, i - 1) : undefined;
    const shortest =
      Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) -
      Math.hypot(gate.width, gate.height) / 2 -
      (previous ? Math.hypot(previous.width, previous.height) / 2 : 0);
    const delta = ms - (r.splits[i - 1] ?? 0);
    return delta > 0 && delta * 0.25 >= shortest && r.gates[i] === gate.id;
  });
}
export const formatTime = (ms: number) =>
  Math.floor(ms / 60000) +
  ":" +
  String(Math.floor(ms / 1000) % 60).padStart(2, "0") +
  "." +
  String(ms % 1000).padStart(3, "0");
