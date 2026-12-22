// Local qualification harness. No authentication or video upload.
import { chromium } from "playwright";
import { createServer } from "node:http";
import fs from "node:fs";
import { build } from "esbuild";

const manifest = JSON.parse(fs.readFileSync("src/modules/studio/reconstruction/models.json"));
const files = process.argv.slice(2);
if (!files.length) throw Error("Pass paths to authorized local MP4 fixtures.");
await build({
  entryPoints: ["src/modules/studio/video.ts"],
  bundle: true,
  format: "esm",
  outfile: ".cache/scan-test.js",
});
const s = createServer((req, res) => {
  if (req.headers.host !== "127.0.0.1:" + s.address().port) return res.writeHead(400).end();
  if (req.url == "/") {
    res.setHeader("Content-type", "text/html");
    return res.end("<video muted playsinline></video>");
  }
  const match = /^\/clip-(\d+)$/.exec(req.url);
  if (/^\/studio\/(small|base)\.(onnx|safetensors)$/.test(req.url)) {
    res.setHeader("Access-Control-Allow-Origin", "*");
  } else {
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  }
  const file =
    match
          ? files[Number(match[1])]
          : req.url === "/video.js"
            ? ".cache/scan-test.js"
            : /^\/studio\/(small|base)\.(onnx|safetensors)$/.test(req.url)
              ? ".cache/da3-weights/" + req.url.split("/").pop()
              : /^\/studio\/[\w.-]+\.(js|mjs|wasm|layout)$/.test(req.url)
                ? "public" + req.url
                : null;
  if (req.method !== "GET" || !file || !fs.existsSync(file)) return res.writeHead(404).end();
  const size = fs.statSync(file).size;
  const start = Number(req.headers.range?.match(/bytes=(\d+)/)?.[1] ?? 0);
  res.setHeader(
    "Content-Type",
    match
      ? "video/mp4"
      : file.endsWith(".wasm")
        ? "application/wasm"
        : file.endsWith(".png")
          ? "image/png"
          : file.endsWith(".onnx")
            ? "application/octet-stream"
            : "text/javascript",
  );
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Length", size - start);
  if (req.headers.range)
    res.writeHead(206, { "Content-Range": "bytes " + start + "-" + (size - 1) + "/" + size });
  fs.createReadStream(file, { start }).pipe(res);
});
await new Promise((r) => s.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + s.address().port;
const browser = await chromium.launch({
  channel: "chrome",
  args:
    process.env.SCAN_TEST_VULKAN === "1"
      ? [
          "--enable-unsafe-webgpu",
          "--enable-features=Vulkan",
          "--use-angle=vulkan",
          "--disable-vulkan-surface",
          "--disable-gpu-watchdog",
          "--ignore-gpu-blocklist",
        ]
      : [],
});
try {
  console.log("Chrome", browser.version());
  for (const i of files.keys()) {
    const page = await browser.newPage();
    await page.route("**/*", (route) =>
      route
        .request()
        .url()
        .startsWith(origin + "/") && route.request().method() === "GET"
        ? route.continue()
        : route.abort(),
    );
    for (const name of ["small", "base"]) {
      const meta = manifest[name];
      const url =
        "https://huggingface.co/" +
        (manifest.revision
          ? manifest.repo + "/resolve/" + manifest.revision + "/" + meta.sha256 + ".onnx"
          : meta.upstream);
      await page.route(url, (route) =>
        route.fulfill({
          status: 302,
          headers: {
            location: origin + "/studio/" + name + (manifest.revision ? ".onnx" : ".safetensors"),
            "access-control-allow-origin": "*",
          },
        }),
      );
    }
    page.on("console", (m) => console.log(m.text().slice(0, 320)));
    page.on("pageerror", (e) => console.error(e.message.slice(0, 350)));
    await page.goto(origin);
    try {
      console.log(
        i,
        await page.evaluate(
          async ({ i, quality }) => {
            const { reconstruct, videoCapable } = await import("/video.js");
            const plans = await videoCapable();
            const plan = plans.find((p) => p.quality === quality);
            if (!plan) throw Error("Profile unavailable");
            const video = document.querySelector("video");
            await new Promise((ok, fail) => {
              video.onloadeddata = ok;
              video.onerror = fail;
              video.src = "/clip-" + i;
            });
            let last = "",
              saved = 0;
            const begin = performance.now();
            const out = await reconstruct(
              video,
              0,
              Math.min(video.duration, plan.seconds),
              plan,
              new AbortController().signal,
              (m) => {
                if (m.kind === "preview") saved++;
                const stage = m.step || m.kind;
                if (last !== stage) {
                  console.log(stage, Math.round(performance.now() - begin));
                  last = stage;
                }
              },
              undefined,
              true,
            );
            return {
              profile: plan.quality,
              duration: video.duration,
              previews: saved,
              splats: out.bytes.byteLength / 32,
              triangles: (out.surface?.indices.length ?? 0) / 3,
              ms: performance.now() - begin,
            };
          },
          { i, quality: process.env.SCAN_PROFILE || "quick" },
        ),
      );
    } catch (e) {
      console.error(i, e.message.slice(0, 260));
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  s.close();
}
