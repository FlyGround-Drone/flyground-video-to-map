import { hullSchema, projectSchema, type MapProjectV3 } from "./project";
import { z } from "zod";
import { validateModel, pixels } from "../maps/model";
import { MAX_SCAN_BYTES } from "../maps/schema";
export type Asset = { id: string; type: "model" | "png" | "jpeg" | "geometry"; data: ArrayBuffer };
const index = z
  .array(
    z
      .object({
        id: z.uuid(),
        type: z.enum(["model", "png", "jpeg", "geometry"]),
        length: z.number().int().positive().max(MAX_SCAN_BYTES),
      })
      .strict(),
  )
  .min(1)
  .max(64);
// Uncompressed, length-prefixed assets. Reject the entire bundle before any loader runs.
export function unpack(bytes: ArrayBuffer): Asset[] {
  const view = new DataView(bytes),
    length = view.getUint32(0, true);
  if (bytes.byteLength > MAX_SCAN_BYTES || length > 8192 || length + 4 > bytes.byteLength)
    throw Error("library");
  const rows = index.parse(
    JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(new Uint8Array(bytes, 4, length))),
  );
  let offset = 4 + length,
    triangles = 0,
    texels = 0;
  if (
    new Set(rows.map((r) => r.id)).size !== rows.length ||
    rows.reduce((n, r) => n + r.length, offset) !== bytes.byteLength
  )
    throw Error("library");
  return rows.map(({ id, type, length }) => {
    const data = bytes.slice(offset, offset + length);
    offset += length;
    if (type === "geometry") decodeHulls(data);
    else if (type === "model") {
      const stats = validateModel(data);
      triangles += stats.triangles;
      texels += stats.texels;
    } else {
      const [w, h] = pixels(new DataView(data), type === "png");
      if (!w || !h || w > 4096 || h > 4096) throw Error("image");
      texels += w * h;
    }
    if (triangles > 2_000_000 || texels > 32_000_000) throw Error("budget");
    return { id, type, data };
  });
}
export function pack(assets: Asset[]) {
  const header = new TextEncoder().encode(
    JSON.stringify(assets.map(({ id, type, data }) => ({ id, type, length: data.byteLength }))),
  );
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0, header.byteLength, true);
  return new Blob([size, header, ...assets.map((a) => a.data)]);
}

// Hulls travel with binary assets, never in the hosted metadata record.
// Content hashes identify individual physical shapes independently of textures.
const geometryId = "00000000-0000-4000-8000-000000000000";
const encoder = new TextEncoder();
const encode = (value: unknown) => encoder.encode(JSON.stringify(value));
async function digest(hull: unknown) {
  const hash = await crypto.subtle.digest("SHA-256", encode(hull));
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}
function decodeHulls(data: ArrayBuffer) {
  if (data.byteLength > 12000000) throw Error("budget");
  return z
    .array(hullSchema)
    .min(1)
    .max(2500)
    .parse(JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(data)));
}
export async function externalize(project: MapProjectV3, assets: Asset[]) {
  const hulls = new Map<string, NonNullable<MapProjectV3["objects"][number]["hull"]>>();
  const objects = await Promise.all(
    project.objects.map(async (o) => {
      if (!o.hull) return o;
      const { hull, ...piece } = o;
      const hullRef = await digest(hull);
      hulls.set(hullRef, hull);
      return { ...piece, hullRef };
    }),
  );
  if (hulls.size) {
    const data = encode(
      Array.from(hulls.keys())
        .sort()
        .map((k) => hulls.get(k)),
    ).buffer;
    assets = [...assets, { id: geometryId, type: "geometry", data }];
  }
  return { project: { ...project, objects }, assets };
}
export async function hydrate(project: MapProjectV3, bytes: ArrayBuffer) {
  const assets = unpack(bytes),
    shapes = assets.find((a) => a.type === "geometry");
  const hulls = new Map<string, ReturnType<typeof hullSchema.parse>>();
  if (shapes) for (const hull of decodeHulls(shapes.data)) hulls.set(await digest(hull), hull);
  let indices = 0,
    vertices = 0;
  const objects = project.objects.map((o) => {
    if (o.asset && !assets.some((a) => a.id === o.asset && a.type === "model")) throw Error("model");
    if (!o.hullRef) return o;
    const { hullRef, ...piece } = o,
      hull = hulls.get(hullRef);
    if (!hull || (indices += hull.indices.length) > 120000 || (vertices += hull.vertices.length) > 360000)
      throw Error("geometry");
    return { ...piece, hull };
  });
  return projectSchema.parse({ ...project, objects });
}
