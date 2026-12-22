export * from "./document";
import type { Draft } from "./document";
export function restoreSnapshot(snapshot: Draft, current: Draft) {
  return { ...snapshot, id: current.id };
}
