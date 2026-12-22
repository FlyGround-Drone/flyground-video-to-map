// Vendored sources stay at the same paths in every host. No network or credentials.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname } from "node:path";
import { strict as assert } from "node:assert";

const json = file => JSON.parse(readFileSync(file, "utf8"));
const digest = data => createHash("sha256").update(data).digest("hex");
const lockFile = "upstream.lock.json";
const lock = json(lockFile);
const allowed = new Set(["flyground-app", "flyground-map-editor", "flyground-video-to-map"]);
const sources = new Map();

function validate(path) {
  assert(/^(src|firmware|vendor|scripts|tests)\/[a-zA-Z0-9_./+-]+$/.test(path), path);
  let prefix = "";
  for (const part of path.split("/")) {
    assert(part.length && !part.startsWith("."), path);
    prefix += (prefix ? "/" : "") + part;
    try {
      assert(!lstatSync(prefix).isSymbolicLink(), path);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}

function verify() {
  sources.clear();
  for (const [repo, entry] of Object.entries(lock)) {
    assert(allowed.has(repo) && /^[a-f0-9]{40}$/.test(entry.commit), repo);
    for (const [file, hash] of Object.entries(entry.files)) {
      validate(file);
      assert(!sources.has(file), "Duplicate ownership of " + file);
      assert.equal(digest(readFileSync(file)), hash, file + " differs from " + repo);
      sources.set(file, repo);
    }
    console.log("Verified", repo, entry.commit, Object.keys(entry.files).length, "files");
  }
}

verify();
const [action, repo, checkout, commit, ...groups] = process.argv.slice(2);
if (action) {
  assert(action === "sync" && allowed.has(repo) && checkout && /^[a-f0-9]{40}$/.test(commit) && groups.length,
    "Usage: npm run upstream -- sync <repo> <local-checkout> <40-character-commit> <group> ...");
  const git = (...args) => execFileSync("git", ["-C", checkout, ...args], { maxBuffer: 16 * 1024 * 1024 });
  const read = path => git("show", commit + ":" + path);
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.name, "@flyground/" + repo.slice("flyground-".length));
  const exports = JSON.parse(read("exports.json"));
  const writes = new Map();
  const files = {};
  for (const group of groups) {
    assert(Object.hasOwn(exports, group) && Array.isArray(exports[group]), group);
    for (const file of exports[group]) {
      validate(file);
      assert(!writes.has(file), file);
      const data = read(file);
      if (sources.has(file)) assert.equal(sources.get(file), repo, file);
      else if (existsSync(file)) assert(readFileSync(file).equals(data), "Local file conflict: " + file);
      writes.set(file, data);
      files[file] = digest(data);
    }
  }
  for (const file of Object.keys(lock[repo]?.files ?? {})) {
    if (!writes.has(file)) unlinkSync(file);
  }
  for (const [file, data] of writes) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  lock[repo] = { commit, groups, files };
  writeFileSync(lockFile, JSON.stringify(lock, null, 2) + "\n");
  verify();
}
if (existsSync("exports.json")) {
  const paths = Object.values(json("exports.json")).flat().sort();
  assert.equal(new Set(paths).size, paths.length);
  for (const file of paths) {
    validate(file);
    assert(lstatSync(file).isFile(), file);
  }
  assert.deepEqual(paths, json("package.json").files, "Update the package file allowlist with exports.json");
  console.log("Checked", paths.length, "exported files");
}
