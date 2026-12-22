import { createStore, get, update } from "idb-keyval";
import { downloadText } from "@/lib/download";
import { MAX_SCAN_BYTES, validateMap } from "../maps/schema";
import { validateMapFile } from "../maps/assets";
import type { MapManifest, MapFileKind } from "../maps/contracts";
import { key, project, type MapProjectV3 } from "./project";
import { pack, unpack, type Asset } from "./library";
import type { DocumentMetadata } from "@/platform/metadata";
export type Draft = {
  id: string;
  manifest: MapManifest & { studio: MapProjectV3 };
  assets: Asset[];
  scan?: Blob;
  // Local review data is never a flight collider or an account attachment.
  review?: { surface?: MapManifest["mesh"]; start?: MapManifest["spawn"]; accepted?: boolean };
  audio?: Blob;
  cover?: Blob;
  updated?: number;
} & DocumentMetadata;
export function blank(name: string): Draft {
  const p = project(),
    id = key();
  return {
    id,
    manifest: {
      version: 1,
      id,
      name,
      studio: p,
      license: "LicenseRef-All-Rights-Reserved",
      units: "metres",
      frame: "ENU",
      spawn: p.starts[0].position,
      boxes: [],
    },
    assets: [],
  };
}
export function files(d: Draft) {
  const out: Partial<Record<MapFileKind, Blob>> = {};
  if (d.assets.length) out.library = pack(d.assets);
  if (d.scan) out.scan = d.scan;
  if (d.audio) out.audio = d.audio;
  if (d.cover) out.cover = d.cover;
  if (d.manifest.mesh) out.collision = new Blob([JSON.stringify(d.manifest.mesh)]);
  return out;
}
export function sizeOf(d: Draft) {
  return (
    d.assets.reduce((n, a) => n + a.data.byteLength, 0) +
    (d.scan?.size ?? 0) +
    (d.review?.surface ? new Blob([JSON.stringify(d.review.surface)]).size : 0) +
    (d.audio?.size ?? 0) +
    (d.cover?.size ?? 0) +
    new Blob([JSON.stringify(d.manifest)]).size
  );
}
const store = () => createStore("flyground-studio-v3", "projects");
export async function drafts(user: string) {
  return (await get<Draft[]>(user, store())) ?? [];
}
export async function remember(user: string, d: Draft, remove = false) {
  if (!remove) validateMap(d.manifest);
  await update<Draft[]>(
    user,
    (rows) => {
      const next = (rows ?? []).filter((r) => r.id !== d.id);
      if (!remove) next.unshift({ ...d, updated: Date.now() });
      if (
        !remove &&
        (next.length > 8 || sizeOf(d) > MAX_SCAN_BYTES || next.reduce((n, v) => n + sizeOf(v), 0) > 512000000)
      )
        throw Error("budget");
      return next;
    },
    store(),
  );
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export async function backup(d: Draft) {
  const entries = Object.entries(files(d)).filter(([k]) => k !== "collision");
  const data: Record<string, string> = {};
  for (const [kind, file] of entries) {
    const reader = new FileReader();
    data[kind] = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  downloadText(d.manifest.name + ".json", JSON.stringify({ version: 3, manifest: d.manifest, data }));
}
export async function restore(file: File) {
  if (file.size > 172000000) throw Error("budget");
  const obj = JSON.parse(await file.text());
  const manifest = validateMap(obj.manifest);
  if (!manifest.studio || obj.version !== 3) throw Error("format");
  const d = blank(manifest.name);
  d.manifest = { ...manifest, id: d.id, studio: manifest.studio };
  for (const kind of ["scan", "audio", "cover", "library"] as const) {
    const text = obj.data?.[kind];
    if (!text) continue;
    if (typeof text !== "string" || text.length > 171000000) throw Error("budget");
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;
    validateMapFile(kind, bytes);
    if (kind === "library") d.assets = unpack(bytes);
    else d[kind] = new Blob([bytes]);
  }
  if (sizeOf(d) > MAX_SCAN_BYTES) throw Error("budget");
  return d;
}
