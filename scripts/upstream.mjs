// Portable bootstrap. Keep identical in all consumers via the workspace sync command.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sources = new Map([
  ["flyground-map-editor", "editor"],
  ["flyground-video-to-map", "video"],
  ["flyground-app", "simulator"],
]);
const json = file => JSON.parse(readFileSync(file, "utf8"));
const sha = data => createHash("sha256").update(data).digest("hex");
const options = { maxBuffer: 64 * 1024 * 1024 };
const git = (cwd, ...args) => execFileSync("git", args, { cwd, ...options });

function inventory(dir) {
  const files = [];
  for (const path of readdirSync(dir, { recursive: true })) {
    const stat = lstatSync(join(dir, path));
    if (stat.isDirectory()) continue;
    assert(stat.isFile(), path);
    files.push(path.replaceAll("\\", "/"));
  }
  return sha(JSON.stringify(files.sort().map(file => [file, sha(readFileSync(join(dir, file)))])));
}

// Public releases only. Fetch exactly the reviewed commit without a token.
function download(repo, { commit, groups }) {
  const dir = mkdtempSync(join(tmpdir(), "flyground-"));
  try {
    git(dir, "init", "-q", "--bare");
    git(dir, "fetch", "--quiet", "--depth=1", "--no-tags", "https://github.com/FlyGround-Drone/" + repo + ".git", commit);
    const surface = JSON.parse(git(dir, "show", commit + ":exports.json"));
    const files = groups.flatMap(group => surface[group]);
    for (const file of files)
      assert(/^(src|firmware|scripts|tests|vendor)\/(?:[\w+-][\w.+-]*\/)*[\w+-][\w.+-]*$/.test(file), file);
    return git(dir, "archive", "--format=tar.gz", commit, "--", ...files);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (existsSync("exports.json")) {
  const paths = Object.values(json("exports.json")).flat().sort();
  assert.deepEqual(paths, json("package.json").files, "Keep package files aligned with exports.json");
  assert.equal(new Set(paths).size, paths.length);
  for (const path of paths) {
    assert(/^(src|firmware|scripts|tests|vendor)\/(?:[\w+-][\w.+-]*\/)*[\w+-][\w.+-]*$/.test(path), path);
    assert(lstatSync(path).isFile(), path);
  }
  console.log("Checked", paths.length, "exported files");
}

const dependencies = json("upstream.lock.json");
mkdirSync("packages", { recursive: true });
assert(lstatSync("packages").isDirectory());
for (const [repo, pin] of Object.entries(dependencies)) {
  const name = sources.get(repo);
  assert(name && /^[a-f0-9]{40}$/.test(pin.commit) && /^[a-f0-9]{64}$/.test(pin.sha256), repo);
  const offline = pin.archive && readFileSync("dependencies/" + name + ".tar.gz");
  if (offline) assert.equal(sha(offline), pin.archive, "Unexpected archive for " + repo);
  const target = join("packages", name);
  if (existsSync(target)) {
    assert(lstatSync(target).isDirectory(), target);
    if (inventory(target) === pin.sha256) continue;
  }
  const bytes = offline || download(repo, pin);
  const dir = mkdtempSync("packages/.install-");
  try {
    execFileSync("tar", ["-xzf", "-", "-C", dir], { input: bytes });
    assert.equal(inventory(dir), pin.sha256, "Unexpected source files for " + repo);
    rmSync(target, { recursive: true, force: true });
    renameSync(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log("Installed", repo, pin.commit);
}
