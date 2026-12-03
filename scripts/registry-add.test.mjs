// SPEC-design-system-v2-migration AC-R1-5 (copied from fleet-feed, F2 review 1515): the CI `shadcn add` step. A ui.shadcn.com outage is retried
// once, then warns and passes (someone else's outage must not redden every PR); any change the add leaves behind,
// tracked or untracked, fails. `npx` is stubbed on PATH, in a throwaway git repo.
// Run: node --test scripts/registry-add.test.mjs
import { it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.resolve(import.meta.dirname, "registry-add.mjs");
const PKG = (deps) => `${JSON.stringify({ name: "app", dependencies: deps }, null, 2)}\n`;
const OUTAGE = "Request to https://ui.shadcn.com/r/colors/neutral.json failed, reason: getaddrinfo EAI_AGAIN ui.shadcn.com";

// plan: one entry per npx call: [exit code, output, file to write (path relative to the repo) or null]
function run(plan, { npx = true, lock, pkg } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-registry-add-"));
  try {
    const bin = path.join(dir, "bin");
    const repo = path.join(dir, "app");
    fs.mkdirSync(bin);
    fs.mkdirSync(path.join(repo, "src"), { recursive: true });
    fs.writeFileSync(path.join(repo, "src/index.css"), "a{}\n");
    fs.writeFileSync(path.join(repo, "package-lock.json"), "{}\n");
    fs.writeFileSync(path.join(repo, "components.json"), "{}\n");
    fs.writeFileSync(path.join(repo, "package.json"), PKG(pkg ?? { "tailwind-merge": "^3.0.0" }));
    if (lock !== undefined) fs.writeFileSync(path.join(repo, "design-system.lock.json"), lock);
    fs.writeFileSync(path.join(dir, "plan.json"), JSON.stringify(plan));
    if (npx) fs.writeFileSync(
      path.join(bin, "npx"),
      `#!/usr/bin/env node
const fs = require("fs"), p = ${JSON.stringify(dir)} + "/calls";
const n = fs.existsSync(p) ? +fs.readFileSync(p, "utf8") : 0;
fs.writeFileSync(p, String(n + 1));
const [code, out, file, content] = JSON.parse(fs.readFileSync(${JSON.stringify(dir)} + "/plan.json", "utf8"))[n];
if (file) fs.writeFileSync(file, content ?? "x\\n");
console.error(out);
process.exit(code);
`,
      { mode: 0o755 },
    );
    const git = (...a) => spawnSync("git", a, { cwd: repo, encoding: "utf8" });
    git("init", "-q");
    git("add", ".");
    git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
    const PATH = npx ? `${bin}:${process.env.PATH}` : bin;
    const r = spawnSync(process.execPath, [SCRIPT], { cwd: repo, encoding: "utf8", env: { ...process.env, PATH } });
    const calls = fs.existsSync(path.join(dir, "calls")) ? +fs.readFileSync(path.join(dir, "calls"), "utf8") : 0;
    return { status: r.status, out: `${r.stdout}${r.stderr}`, calls };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

it("a clean add that reproduces the committed files passes", () => {
  const r = run([[0, "ok", null]]);
  assert.equal(r.status, 0, r.out);
  assert.equal(r.calls, 1);
});

it("a ui.shadcn.com outage is retried once, then warns and passes", () => {
  const r = run([[1, OUTAGE, null], [1, OUTAGE, null]]);
  assert.equal(r.status, 0, r.out);
  assert.equal(r.calls, 2);
  assert.match(r.out, /::warning::.*ui\.shadcn\.com/);
});

it("an outage that clears on the retry is checked like any add", () => {
  const r = run([[1, OUTAGE, null], [0, "ok", "src/index.css"]]);
  assert.equal(r.status, 1, r.out);
  assert.equal(r.calls, 2);
});

it("a changed tracked file fails", () => {
  const r = run([[0, "ok", "src/index.css"]]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /src\/index\.css/);
});

it("a changed file outside src/ fails too (components.json)", () => {
  const r = run([[0, "ok", "components.json"]]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /components\.json/);
});

it("a lockfile npm rewrote for the same packages is put back, not drift", () => {
  const r = run([[0, "ok", "package-lock.json"]]);
  assert.equal(r.status, 0, r.out);
});

it("an untracked file the add wrote at the root fails (tsconfig.json)", () => {
  const r = run([[0, "ok", "tsconfig.json"]]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /\?\? tsconfig\.json/);
});

it("an untracked file the add wrote fails", () => {
  const r = run([[0, "ok", "src/new-component.tsx"]]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /\?\? src\/new-component\.tsx/);
});

it("any other add failure fails, with no retry", () => {
  const r = run([[1, "Learn more at https://ui.shadcn.com/docs/components-json", null]]);
  assert.equal(r.status, 1, r.out);
  assert.equal(r.calls, 1);
});

it("an npx that can't be spawned fails loudly, naming the error", () => {
  const r = run([], { npx: false });
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /registry-add: could not run npx: .*ENOENT/);
});

it("a lock that isn't valid JSON is can't-run (2), not drift, and runs no add", () => {
  const r = run([[0, "ok", null]], { lock: '{ "items": { "a": 1, } }\n' });
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /design-system\.lock\.json is not valid JSON/);
  assert.equal(r.calls, 0);
});

it("npm moving an already-listed package to a newer version is not drift (put back)", () => {
  const r = run([[0, "ok", "package.json", PKG({ "tailwind-merge": "^3.4.0" })]]);
  assert.equal(r.status, 0, r.out);
});

it("a package the items need that package.json doesn't list is drift", () => {
  const r = run([[0, "ok", "package.json", PKG({ "tailwind-merge": "^3.0.0", "@fontsource-variable/inter": "^5.3.0" })]]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /@fontsource-variable\/inter: \(not listed\) -> dependencies 5/);
});

it("a package moved to another major is drift", () => {
  const r = run([[0, "ok", "package.json", PKG({ "tailwind-merge": "^4.0.0" })]]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /tailwind-merge: dependencies 3 -> dependencies 4/);
});

it("a package moved between dependencies and devDependencies is drift", () => {
  const r = run([[0, "ok", "package.json", `${JSON.stringify({ name: "app", devDependencies: { "tailwind-merge": "^3.0.0" } }, null, 2)}\n`]]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /tailwind-merge: dependencies 3 -> devDependencies 3/);
});

it("a package.json that isn't valid JSON after the add is can't-run (2)", () => {
  const r = run([[0, "ok", "package.json", "{ broken"]]);
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /package\.json is not valid JSON/);
});

it("a 0.x minor move is breaking under semver, so it is drift", () => {
  const r = run([[0, "ok", "package.json", PKG({ "tailwind-merge": "^3.0.0", "@base-ui/react": "^0.5.0" })]], { pkg: { "tailwind-merge": "^3.0.0", "@base-ui/react": "^0.4.2" } });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /@base-ui\/react: dependencies 0\.4 -> dependencies 0\.5/);
});

it("a 0.x patch move is not drift", () => {
  const r = run([[0, "ok", "package.json", PKG({ "tailwind-merge": "^3.0.0", "@base-ui/react": "^0.4.9" })]], { pkg: { "tailwind-merge": "^3.0.0", "@base-ui/react": "^0.4.2" } });
  assert.equal(r.status, 0, r.out);
});
