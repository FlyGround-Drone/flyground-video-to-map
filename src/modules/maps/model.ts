import { z } from "zod";
import { MAX_SCAN_BYTES } from "./schema";

const index = z.number().int().nonnegative();
const number = z.number().finite().min(-10000).max(10000);
const gltf = z.object({
  asset: z.object({ version: z.literal("2.0") }),
  buffers: z.array(z.object({ byteLength: index })).length(1),
  bufferViews: z
    .array(
      z.object({
        buffer: z.literal(0),
        byteOffset: index.default(0),
        byteLength: index,
        byteStride: index.min(4).max(252).optional(),
      }),
    )
    .max(8192),
  accessors: z
    .array(
      z.object({
        bufferView: index,
        byteOffset: index.default(0),
        componentType: index,
        count: index.min(1).max(6_000_000),
        type: z.enum(["SCALAR", "VEC2", "VEC3", "VEC4"]),
        sparse: z.never().optional(),
      }),
    )
    .max(8192),
  meshes: z
    .array(
      z.object({
        primitives: z
          .array(
            z.object({
              attributes: z.record(z.string(), index),
              indices: index.optional(),
              mode: z.literal(4).optional(),
              targets: z.never().optional(),
            }),
          )
          .min(1)
          .max(512),
      }),
    )
    .min(1)
    .max(1024),
  nodes: z
    .array(
      z.object({
        mesh: index.optional(),
        children: z.array(index).max(2048).default([]),
        rotation: z.array(number).length(4).optional(),
        translation: z.array(number).length(3).optional(),
        scale: z.array(number).length(3).optional(),
        matrix: z.array(number).length(16).optional(),
      }),
    )
    .max(2048),
  scenes: z
    .array(z.object({ nodes: z.array(index).max(2048) }))
    .min(1)
    .max(8),
  scene: index.default(0),
  images: z
    .array(z.object({ bufferView: index, mimeType: z.enum(["image/png", "image/jpeg"]) }))
    .max(64)
    .default([]),
  textures: z
    .array(z.object({ source: index }))
    .max(64)
    .default([]),
  materials: z.array(z.object({})).max(512).optional(),
  animations: z.never().optional(),
  skins: z.never().optional(),
  extensionsRequired: z.never().optional(),
});

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Choose a static GLB with embedded textures.");
}
export function pixels(v: DataView, png: boolean) {
  if (png) {
    check(v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a && v.getUint32(12) === 0x49484452);
    return [v.getUint32(16), v.getUint32(20)];
  }
  check(v.getUint16(0) === 0xffd8);
  for (let at = 2; at + 9 < v.byteLength;) {
    const marker = v.getUint16(at),
      len = v.getUint16(at + 2);
    check(len >= 2 && marker >= 0xff00);
    if ([0xffc0, 0xffc1, 0xffc2].includes(marker)) return [v.getUint16(at + 7), v.getUint16(at + 5)];
    at += 2 + len;
  }
  throw new Error("Invalid embedded image.");
}

// Validate the binary envelope, all referenced ranges and expansion before passing bytes to Three.
export function validateModel(bytes: ArrayBuffer, limits = {
  bytes: MAX_SCAN_BYTES, triangles: 2_000_000, texels: 32_000_000,
}) {
  const view = new DataView(bytes),
    size = bytes.byteLength;
  check(
    size >= 32 &&
      size <= limits.bytes &&
      view.getUint32(0, true) === 0x46546c67 &&
      view.getUint32(4, true) === 2 &&
      view.getUint32(8, true) === size &&
      view.getUint32(16, true) === 0x4e4f534a,
  );
  const json = view.getUint32(12, true),
    start = 28 + json;
  check(
    json <= 2_000_000 &&
      json % 4 === 0 &&
      start <= size &&
      view.getUint32(start - 4, true) === 0x004e4942 &&
      view.getUint32(start - 8, true) === size - start,
  );
  const data = gltf.parse(
    JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes, 20, json)),
      (key, value) => {
        check(!["uri", "extensions", "__proto__", "prototype", "constructor"].includes(key));
        return value;
      },
    ),
  );
  const bin = data.buffers[0].byteLength;
  check(bin <= size - start && size - start - bin <= 3 && data.scenes[data.scene]);
  // Three copies individual views. Count overlapping and repeated references against a separate budget.
  let copied = 0;
  for (const v of data.bufferViews)
    check(v.byteOffset + v.byteLength <= bin && (copied += v.byteLength) <= limits.bytes);
  let expanded = 0,
    texels = 0,
    triangles = 0,
    primitives = 0;
  const ranges = data.accessors.map((a) => {
    const v = data.bufferViews[a.bufferView],
      width =
        a.componentType === 5126 || a.componentType === 5125
          ? 4
          : [5122, 5123].includes(a.componentType)
            ? 2
            : [5120, 5121].includes(a.componentType)
              ? 1
              : 0;
    const stride = width * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    check(
      v &&
        width &&
        a.byteOffset % width === 0 &&
        (v.byteStride ?? stride) >= stride &&
        a.byteOffset + (a.count - 1) * (v.byteStride ?? stride) + stride <= v.byteLength,
    );
    expanded += a.count * (v.byteStride ?? stride);
    check(expanded <= Math.min(192_000_000,limits.bytes*3));
    return { at: start + v.byteOffset + a.byteOffset, step: v.byteStride ?? stride, width };
  });
  const imageSizes = data.images.map((image) => {
    const v = data.bufferViews[image.bufferView];
    check(v && (copied += v.byteLength) <= limits.bytes * 2);
    const [w, h] = pixels(
      new DataView(bytes, start + v.byteOffset, v.byteLength),
      image.mimeType === "image/png",
    );
    check(w && h && w <= 4096 && h <= 4096);
    return w * h;
  });
  for (const texture of data.textures) check((texels += imageSizes[texture.source]) <= limits.texels);
  const visited = new Set<number>();
  function visit(id: number, depth: number) {
    const node = data.nodes[id];
    check(node && depth < 64 && !visited.has(id));
    visited.add(id);
    for (const child of node.children) visit(child, depth + 1);
    if (node.mesh === undefined) return;
    const mesh = data.meshes[node.mesh];
    check(mesh);
    for (const prim of mesh.primitives) {
      const pos = data.accessors[prim.attributes.POSITION],
        range = ranges[prim.attributes.POSITION];
      check(
        ++primitives <= 2048 &&
          pos?.type === "VEC3" &&
          pos.componentType === 5126 &&
          Object.values(prim.attributes).every((i) => data.accessors[i]?.count === pos.count),
      );
      const idx = prim.indices === undefined ? undefined : data.accessors[prim.indices];
      const count = idx?.count ?? pos.count;
      check(count % 3 === 0 && (triangles += count / 3) <= limits.triangles);
      if (prim.indices !== undefined) {
        check(idx?.type === "SCALAR" && [5121, 5123, 5125].includes(idx.componentType));
        const r = ranges[prim.indices];
        for (let i = 0, at = r.at; i < count; i++, at += r.step)
          check(
            (r.width === 1
              ? view.getUint8(at)
              : r.width === 2
                ? view.getUint16(at, true)
                : view.getUint32(at, true)) < pos.count,
          );
      }
      check((expanded += pos.count * 12) <= Math.min(256_000_000,limits.bytes*4));
      for (let i = 0, at = range.at; i < pos.count; i++, at += range.step)
        for (let axis = 0; axis < 12; axis += 4) check(Math.abs(view.getFloat32(at + axis, true)) <= 10000);
    }
  }
  for (const scene of data.scenes) for (const root of scene.nodes) visit(root, 0);
  check(triangles > 0);
  return { triangles, texels };
}
