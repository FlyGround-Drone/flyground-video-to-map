# FlyGround Video to Map

Turn a short video into a 3D scan, check its scale and place a launch point. The browser processes your footage locally.

## Run locally

Install Docker with Compose. Clone the repository and run the following in a terminal.

```sh
git clone https://github.com/FlyGround-Drone/flyground-video-to-map.git
cd flyground-video-to-map
docker compose up --build
```

Open [127.0.0.1:3202](http://127.0.0.1:3202) in a current Chrome browser. No account, API key or database is required. Stop with `docker compose down`.

Use a desktop browser with WebGPU and hardware acceleration. Choose a clip, inspect coverage and select a quality level. Move slowly across a textured, stationary scene with plenty of overlap. Review the reconstructed surface, then choose **Export**. Import the JSON in the editor or simulator.

The first reconstruction fetches pinned model weights from Hugging Face. See [model revisions, sizes and hashes](src/modules/studio/reconstruction/models.json). The browser caches verified weights when storage permits. Supported profiles depend on the GPU. The runtime lives in `src/modules/studio/reconstruction` and `scripts/reconstruction` contains the offline export tools. Only the `video` group is exported. Project formats come from the editor.

![Video selection with WebGPU](docs/desktop.png)

[Unsupported device fallback](docs/touch.png)

## Develop

Use Node 22 and npm 11.6.0. A `devenv.nix` shell is included.

```sh
npx --yes npm@11.6.0 ci
npm run upstream
npm run dev
```

Stop the development server before running the production browser tests.

```sh
npm run check
npm run licenses
npm run build
npx playwright install chrome
npm run test:browser
```

[Open an issue](https://github.com/FlyGround-Drone/flyground-video-to-map/issues) or read [Contributing](CONTRIBUTING.md) to submit changes.

The editor supplies the project format and shared controls. `npm run upstream` installs and verifies the exact sources in `upstream.lock.json` under the ignored `packages/` directory.

[Simulator](https://github.com/FlyGround-Drone/flyground-app) · [3D editor](https://github.com/FlyGround-Drone/flyground-map-editor) · [Video to map](https://github.com/FlyGround-Drone/flyground-video-to-map)

### Verify a reconstruction

With a working WebGPU browser and an authorized video, run `npm run build:worker`. Place the verified model file in `.cache/da3-weights/small.onnx` for Quick or `base.onnx` for Balanced. Match its digest against `models.json`. Run `SCAN_PROFILE=quick node scripts/reconstruction/browser.mjs /path/to/clip.mp4`. The loopback harness reads the clip and weights from disk. It reports preview count, splats, triangles and elapsed time. The Linux harness accepts `SCAN_TEST_VULKAN=1` when the local driver supports Vulkan.

## License

[Source-available for noncommercial use](LICENSE). Commercial use and public hosting require prior written permission. Third-party components retain their [own terms](THIRD_PARTY_NOTICES.md). Use only media you have the right to process and share.
