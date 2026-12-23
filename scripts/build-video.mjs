import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
await mkdir("public/studio", { recursive: true });
for (const variant of ["small", "base"])
  await copyFile(new URL("./reconstruction/" + variant + ".json.gz", import.meta.url), "public/studio/" + variant + ".layout");
await build({
  entryPoints: {
    reconstruction: fileURLToPath(new URL("../src/modules/studio/reconstruction/scan.worker.ts", import.meta.url)),
    featworker: "node_modules/splat.js/src/sfm/featworker.js",
    pairworker: "node_modules/splat.js/src/sfm/pairworker.js",
  },
  outdir: "public/studio",
  platform: "browser",
  target: "es2022",
  bundle: true,
  format: "esm",
  minify: true,
  alias: { "onnxruntime-web/webgpu": "/studio/ort.webgpu.min.mjs" },
  external: ["/studio/*"],
});
for (const file of [
  "ort.webgpu.min.mjs",
  ...["asyncify", "jspi", "jsep"].flatMap((kind) =>
    ["mjs", "wasm"].map((suffix) => "ort-wasm-simd-threaded." + kind + "." + suffix),
  ),
])
  await copyFile("node_modules/onnxruntime-web/dist/" + file, "public/studio/" + file);
