#!/usr/bin/env node
// homepad's CI registry check (SPEC-design-system-v2-migration AC-R1-5, copied from fleet-feed's AC-F05 check): the real
// `shadcn add` of the @homelab items, against Gitea raw, must reproduce the committed files. The items are the theme
// (utility + homepad's indigo accent, which carry the CLI-written :root / .dark blocks in src/index.css) plus every item
// in design-system.lock.json, so a component added in a later round is checked without editing this file. A
// ui.shadcn.com outage is retried once, then reported as a warning and passes, like ds-check.mjs. Anything the add
// leaves behind anywhere in the tree, a changed file or an untracked one (package-lock.json, tsconfig.json and
// design-system.lock.json included: #867 review), fails. Run from the repo root, in a clean checkout.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { shadcnOutage, withOutageRetry } from "./shadcn-outage.mjs";

const THEME = ["theme-utility", "accent-homepad"];
// A lock that isn't valid JSON (a conflict marker, a trailing comma) is "can't run" (2), as in ds-lock.mjs, not drift.
let locked = [];
if (fs.existsSync("design-system.lock.json")) {
  try {
    locked = Object.keys(JSON.parse(fs.readFileSync("design-system.lock.json", "utf8")).items ?? {});
  } catch (e) {
    console.error(`registry-add: design-system.lock.json is not valid JSON: ${e.message}`);
    process.exit(2);
  }
}
const ITEMS = [...new Set([...THEME, ...locked])].map((n) => `@homelab/${n}`);

let lastHost;
function add() {
  // `shadcn add` installs the items' npm dependencies, and the registry token is in this environment: install with
  // lifecycle scripts off (npm_config_ignore_scripts), so no package's install script runs where it could read it.
  // package.json and the lockfile are still written, so a missing dependency still shows as drift (#867 review).
  const r = spawnSync("npx", ["--no-install", "shadcn", "add", ...ITEMS, "-y", "--overwrite"], {
    encoding: "utf8",
    env: { ...process.env, npm_config_ignore_scripts: "true" },
  });
  if (r.error) {
    console.error(`registry-add: could not run npx: ${r.error.message}`);
    process.exit(2);
  }
  process.stdout.write(r.stdout ?? "");
  process.stderr.write(r.stderr ?? "");
  const host = r.status !== 0 && shadcnOutage(`${r.stdout}${r.stderr}`);
  lastHost = host;
  return { status: r.status ?? 2, host };
}

// The part of a range that semver treats as breaking: the major, or for 0.x the minor (0.4 -> 0.5 breaks), or for
// 0.0.x the patch. "^3.4.0" -> "3", "^0.4.2" -> "0.4", "~0.0.3" -> "0.0.3".
const compatible = (range) => {
  const v = String(range).match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!v) return String(range);
  const [, a, b = "0", c = "0"] = v;
  return a !== "0" ? a : b !== "0" ? `0.${b}` : `0.0.${c}`;
};
// Each listed package -> "<section> <compatible part>", e.g. "dependencies 3" for tailwind-merge ^3.4.0.
const listing = (pkg) => {
  const out = new Map();
  for (const section of ["dependencies", "devDependencies"]) {
    for (const [name, range] of Object.entries(pkg?.[section] ?? {})) out.set(name, `${section} ${compatible(range)}`);
  }
  return out;
};
const readPkg = () => {
  if (!fs.existsSync("package.json")) return null;
  try {
    return JSON.parse(fs.readFileSync("package.json", "utf8"));
  } catch (e) {
    console.error(`registry-add: package.json is not valid JSON: ${e.message}`);
    process.exit(2);
  }
};
const before = listing(readPkg());

const code = withOutageRetry(add, "registry-add", "the registry files were NOT checked (an outage, not drift)");
if (code !== 0 || lastHost) process.exit(code);

// `shadcn add` also runs `npm install <the items' dependencies>`, and npm moves an already-listed package to its
// newest release. A new minor or patch upstream is not drift, so package.json and the lockfile count only for which
// packages are listed, in which section, at which major: a package added or removed, moved between dependencies and
// devDependencies, or moved to another major fails; anything smaller is put back.
const after = listing(readPkg());
const changed = [...new Set([...before.keys(), ...after.keys()])]
  .filter((n) => before.get(n) !== after.get(n))
  .map((n) => `  ${n}: ${before.get(n) ?? "(not listed)"} -> ${after.get(n) ?? "(not listed)"}`);
if (changed.length) {
  console.error("registry-add: shadcn add changed what package.json lists (package, section or major version):");
  console.error(changed.join("\n"));
  process.exit(1);
}
for (const f of ["package.json", "package-lock.json"]) {
  if (fs.existsSync(f)) spawnSync("git", ["checkout", "--", f], { encoding: "utf8" });
}

const status = spawnSync("git", ["status", "--porcelain"], { encoding: "utf8" });
if (status.status !== 0) {
  process.stderr.write(status.stderr);
  process.exit(2);
}
if (status.stdout.trim() !== "") {
  console.error("registry-add: shadcn add changed the committed registry files (or wrote new ones):");
  console.error(status.stdout);
  spawnSync("git", ["--no-pager", "diff"], { stdio: "inherit" });
  process.exit(1);
}
console.log("registry-add: shadcn add reproduced the committed files");
