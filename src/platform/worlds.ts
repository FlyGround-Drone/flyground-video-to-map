import { z } from "zod";
import type { MapProjectV3, Piece } from "@/modules/studio/project";

// A referenced external environment is not a self-contained map.
export const storedWorldSchema = z.string().refine(() => false, "This project needs its original scenery.");
export const STEP = 6.25;
export function isInterior(id: string): boolean {
  throw Error("Unavailable scenery: " + id);
}
export function worldInfo(id: string): { half: number } {
  throw Error("Unavailable scenery: " + id);
}
export function height(id: string, x: number, y: number): number {
  throw Error("Unavailable scenery: " + id + " at " + x + ", " + y);
}
export function nearby(project: MapProjectV3, x: number, y: number): string[] {
  if (project.world) height(project.world, x, y);
  return [];
}
export function scenery(project: MapProjectV3, key: string): Piece[] {
  if (project.world) throw Error("Unavailable tile " + key);
  return [];
}
