#!/usr/bin/env node
// Locks the @homelab registry files an app installed (AC-G02) and checks them for drift in app CI (AC-G03).
// Ships to apps as a registry:file item; run it from the APP's root (reads components.json, writes design-system.lock.json).
//   node scripts/ds-lock.mjs [--theme <t>] [--accent <a>]  -> fetch registry.json from the pinned tag, lock the sha256 of every
//                                                             installed item's files; keeps theme/accent/ejected from the old lock
// The file set (both modes): an item is installed when any of its files is in the app, and the lock then holds EVERY file
// shadcn add installs for it. A missing one is drift in both modes: --check reports it, and lock-write exits 1 naming it and
// writes nothing (a deleted registry file is drift, not a smaller lock), unless the path is ejected with a reason.
//   node scripts/ds-lock.mjs --check                       -> fetch each locked item from the pinned tag; fail on any file that
//                                                             differs from the registry copy unless it's in "ejected" with a reason
// "The registry copy" is what `npx shadcn@4 add` installs for THIS app, not the raw item: shadcn strips "use client" under
// rsc:false and rewrites imports to the app's aliases. So both modes run the real CLI into a scratch dir holding copies of the
// app's components.json, package.json, tsconfig/jsconfig and framework configs (npm/pnpm/yarn/bun are no-op shims there, and
// the items come from a local proxy of the fetches below), and hash what it wrote. Landing paths come from components.json's
// aliases through the tsconfig/jsconfig paths (shadcn's rule); a path the CLI did not write is exit 2 (can't locate), never a
// silently smaller lock.
// The pin is the tag in the @homelab url (<gitea>/Code/design-system/raw/tag/vX.Y.Z/public/r/{name}.json); ${VAR} in the url
// and headers expands from the env, as the shadcn CLI does (Authorization: Bearer ${DS_REGISTRY_TOKEN}). The token is never printed.
// A header whose whole value is unset ${VAR}s is not sent; one with no ${VAR} is sent as written, even blank.
// An unset or empty ${VAR} (whitespace-only counts as empty) is exit 2 naming it: expanded to "", ${DS_REGISTRY_ORIGIN}/... is a relative url, which reads as an outage.
// So is a url that isn't http(s) once expanded, and a header value fetch rejects: only network errors and timeouts are an outage.
// A network error is one whose cause code is ECONNREFUSED, ECONNRESET, ETIMEDOUT, EAI_AGAIN, UND_ERR_SOCKET or
// UND_ERR_CONNECT_TIMEOUT; any other fetch error (a TLS error, ENOTFOUND for a typo'd host, a port fetch refuses) is exit 2.
// Network errors, timeouts, 408, 429 and 5xx are retried (3 attempts, backoff from DS_LOCK_RETRY_MS, default 1000, or the
// server's Retry-After capped at 10x that; per-request timeout DS_LOCK_TIMEOUT_MS, default 10000). Outage != drift: --check then warns and exits 0; write mode exits 2 (nothing to record).
// Exit codes: 0 ok (or outage warning with --check), 1 drift (either mode), or the lock's tag != the pinned tag (with --check),
// 2 can't run: missing/invalid components.json or lock, no @homelab registry, no tag in the url, an unset or empty ${VAR}, a url that isn't http(s)
// or has credentials in it (user:password@: fetch would put the url in its error), an invalid header, a fetch error that is
// not an outage (only its cause code is printed), an ejected entry with no
// reason, 401/403/404 from the registry (Gitea answers 404 for a private repo without auth), an item it can't locate, a lock
// that would have 0 items, shadcn add failing, or any other error.
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

const die = (code, msg) => { console.error(`ds-lock: ${msg}`); process.exit(code); };
process.on("uncaughtException", (e) => die(2, `unexpected error: ${e?.message ?? e}`));
process.on("unhandledRejection", (e) => die(2, `unexpected error: ${e?.message ?? e}`));

const CHECK = process.argv.includes("--check");
const flag = (name) => {
  const i = process.argv.indexOf(name), v = process.argv[i + 1];
  if (i > 0 && (!v || v.startsWith("--"))) die(2, `usage: ${name} needs a value (node scripts/ds-lock.mjs [--theme <t>] [--accent <a>])`);
  return i > 0 ? v : undefined;
};
const THEME = flag("--theme"), ACCENT = flag("--accent"); // before components.json: a usage error first
const LOCK_FILE = "design-system.lock.json";
const RETRY_MS = Number(process.env.DS_LOCK_RETRY_MS ?? 1000), TIMEOUT_MS = Number(process.env.DS_LOCK_TIMEOUT_MS ?? 10000);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const readJson = (file) => {
  if (!fs.existsSync(file)) die(2, `${file} is missing (run from the app root${file === LOCK_FILE ? "; write it with node scripts/ds-lock.mjs" : ""})`);
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { die(2, `${file}: invalid JSON: ${e.message}`); }
};

// ---------- components.json: the pinned url, headers, and where each file type lands ----------
const cfg = readJson("components.json");
const reg = cfg.registries?.["@homelab"];
if (!reg || (typeof reg !== "string" && typeof reg?.url !== "string")) die(2, `components.json: registries["@homelab"] (a url string or { url, headers }) is missing`);
// the one ${VAR} expansion: an unset, empty or whitespace-only var is exit 2 naming it, or "" when lenient
const expand = (s, { lenient = false } = {}) => String(s).replace(/\$\{(\w+)\}/g, (_, k) => process.env[k]?.trim() ? process.env[k] : lenient ? "" : die(2, `components.json: \${${k}} is unset or empty (registries["@homelab"] needs it)`));
const URL_TEMPLATE = typeof reg === "string" ? reg : reg.url;
const URL_BASE = expand(URL_TEMPLATE); // an unset ${VAR} fails here, before shadcn add runs
// a url fetch can't use would throw like an outage: check it here instead (the url isn't printed: a ${VAR} may be secret)
const url = (() => { try { return new URL(URL_BASE); } catch {} })();
if (url?.protocol !== "http:" && url?.protocol !== "https:") die(2, `components.json: registries["@homelab"].url is not an http(s) url once its \${VAR}s are expanded`);
if (url.username || url.password) die(2, `components.json: credentials in the registry url are not allowed; use a header (registries["@homelab"].headers)`);
const HEADERS = Object.fromEntries(Object.entries(isObj(reg.headers) ? reg.headers : {})
  .filter(([, v]) => expand(v, { lenient: true }).trim() || !String(v).trim()) // blank only because of its ${VAR}s: not sent
  .map(([k, v]) => [k, expand(v)]));
for (const [k, v] of Object.entries(HEADERS)) {
  try { new Headers([[k, v]]); } catch { die(2, `components.json: registries["@homelab"].headers["${k}"] is not a valid header once its \${VAR}s are expanded (value not shown)`); }
}
const TAG = URL_BASE.match(/\/tag\/(v\d+\.\d+\.\d+)\//)?.[1];
if (!TAG) die(2, `components.json: registries["@homelab"].url has no /tag/vX.Y.Z/ pin (AC-G01)`);

// tsconfig.json / jsconfig.json are JSONC: drop comments and trailing commas outside strings ("./src/*" holds a "/*")
const jsonc = (t) => JSON.parse(t.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=\s*[}\]])/g, (m, str) => str ?? ""));
function tsPaths() {
  const file = ["tsconfig.json", "jsconfig.json"].find((f) => fs.existsSync(f));
  let paths, base;
  for (let f = file, n = 0; f && n < 10 && !paths; n++) { // the nearest compilerOptions.paths up the relative extends chain
    let c;
    try { c = jsonc(fs.readFileSync(f, "utf8")); } catch (e) { die(2, `${f}: invalid JSON: ${e.message}`); }
    const o = c.compilerOptions ?? {};
    if (o.paths) { paths = o.paths; base = path.join(path.dirname(f), o.baseUrl ?? "."); }
    f = typeof c.extends === "string" && c.extends.startsWith(".") ? path.join(path.dirname(f), c.extends.endsWith(".json") ? c.extends : `${c.extends}.json`) : null;
  }
  return { file, paths: paths ?? {}, base };
}
const TS = tsPaths();
// an import alias -> its dir relative to the app root, by the longest matching paths pattern (TypeScript's rule)
function aliasDir(alias) {
  let best;
  for (const [k, targets] of Object.entries(TS.paths)) {
    const [pre, suf = null] = k.split("*");
    const hit = suf === null ? (alias === k ? "" : null) : alias.startsWith(pre) && alias.endsWith(suf) && alias.length >= pre.length + suf.length ? alias.slice(pre.length, alias.length - suf.length) : null;
    if (hit !== null && (!best || pre.length > best.pre.length)) best = { pre, to: String(targets?.[0] ?? "").replace("*", hit) };
  }
  if (!best) die(2, `can't locate files for alias "${alias}": no compilerOptions.paths entry in ${TS.file ?? "tsconfig.json/jsconfig.json"} matches it`);
  return path.posix.normalize(path.relative(".", path.join(TS.base, best.to)).split(path.sep).join("/"));
}
const ALIAS_FOR = { "registry:ui": "ui", "registry:lib": "lib", "registry:hook": "hooks", "registry:component": "components", "registry:block": "components" };
// where shadcn add writes a registry file, relative to the app root (its resolveFilePath, for the targets this registry uses)
function landed(f) {
  let p;
  if (f.target?.startsWith("~/")) p = f.target.slice(2);
  else if (f.target) p = (fs.existsSync("src") ? "src/" : "") + f.target.replace("src/", "");
  else {
    const key = ALIAS_FOR[f.type];
    if (!key) die(2, `registry file ${f.path}: type ${f.type} has no target and no alias to land under`);
    if (typeof cfg.aliases?.[key] !== "string") die(2, `components.json: aliases.${key} is missing (needed for ${f.path})`);
    const dir = aliasDir(cfg.aliases[key]), segs = f.path.split("/"), i = segs.indexOf(dir.split("/").pop());
    p = `${dir}/${i === -1 ? segs.at(-1) : segs.slice(i + 1).join("/")}`;
  }
  return cfg.tsx === false ? p.replace(/\.tsx?$/, (x) => (x === ".tsx" ? ".jsx" : ".js")) : p;
}
const appHash = (p) => (fs.existsSync(p) ? sha(fs.readFileSync(p)) : null);

// ---------- registry fetch: retry outages, never retry an answer ----------
const OUTAGE = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"]);
async function get(name) {
  for (let attempt = 1; ; attempt++) {
    let wait = RETRY_MS * 2 ** (attempt - 1);
    try {
      // {name} is the template's own placeholder: filled in before the ${VAR}s, so one inside a var's value stays as written
      const res = await fetch(expand(URL_TEMPLATE.replace("{name}", name)), { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status >= 500 || res.status === 408 || res.status === 429) { // transient: the server said "later", not "no"
        const ra = res.headers.get("retry-after"), ms = ra === null ? NaN : /^\d+$/.test(ra.trim()) ? ra * 1000 : Date.parse(ra) - Date.now();
        if (ms >= 0) wait = Math.min(ms, RETRY_MS * 10);
      } else {
        if (res.status === 404) die(2, `${name}.json: 404: check DS_REGISTRY_TOKEN and the tag (Gitea answers 404 for a private repo without auth)`);
        if (res.status === 401 || res.status === 403) die(2, `${name}.json: ${res.status}: check DS_REGISTRY_TOKEN`);
        if (!res.ok) die(2, `${name}.json: HTTP ${res.status}`);
        const body = await res.text(); // Gitea raw is text/plain, so no res.json() content-type trust
        try { return JSON.parse(body); } catch (e) { die(2, `${name}.json: invalid JSON: ${e.message}`); }
      }
    } catch (e) { // an outage is a timeout or a network error, by its cause code (not undici's wording); anything else is exit 2:
      // TLS, ENOTFOUND (a typo'd host), a port fetch refuses. Never e.message: fetch puts the url, and a ${VAR} secret in it, there
      if (e?.name !== "TimeoutError" && !OUTAGE.has(e?.cause?.code)) die(2, `${name}.json: the request failed and it is not a registry outage (cause code: ${e?.cause?.code ?? "none"})`);
    }
    if (attempt === 3) {
      if (CHECK) { console.error(`ds-lock: warning: registry unreachable after 3 attempts: drift NOT checked`); process.exit(0); }
      die(2, `registry unreachable after 3 attempts: ${LOCK_FILE} NOT written`);
    }
    await new Promise((r) => setTimeout(r, wait));
  }
}

// ---------- the lock ----------
function readLock() {
  const lock = readJson(LOCK_FILE);
  if (!isObj(lock)) die(2, `${LOCK_FILE}: must be a JSON object`);
  if (lock.ejected !== undefined && !Array.isArray(lock.ejected)) die(2, `${LOCK_FILE}: ejected must be an array`);
  (lock.ejected ?? []).forEach((e, i) => {
    if (typeof e?.path !== "string" || !e.path) die(2, `${LOCK_FILE}: ejected[${i}].path is missing`);
    if (typeof e.reason !== "string" || !e.reason.trim()) die(2, `${LOCK_FILE}: ejected[${i}] (${e.path}) has no reason: say why it diverges (AC-G03)`);
  });
  if (lock.items !== undefined && !isObj(lock.items)) die(2, `${LOCK_FILE}: items must be an object of item -> { files }`);
  return lock;
}

// ---------- what shadcn add installs for this app: the real CLI into a scratch copy ----------
const scratch = [];
let child;
process.on("exit", () => { child?.kill(); for (const d of scratch) fs.rmSync(d, { recursive: true, force: true }); });
async function install(names) {
  const items = new Map();
  const proxy = http.createServer(async (req, res) => {
    const name = req.url.match(/^\/([\w-]+)\.json$/)?.[1];
    if (!name) return res.writeHead(404).end();
    if (!items.has(name)) items.set(name, await get(name)); // the same retry/outage rules as every other fetch
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(items.get(name)));
  });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ds-lock-app-")), bin = fs.mkdtempSync(path.join(os.tmpdir(), "ds-lock-bin-"));
  scratch.push(dir, bin);
  for (const e of fs.readdirSync(".", { withFileTypes: true })) {
    if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") fs.mkdirSync(path.join(dir, e.name)); // src/, app/: shadcn's src-dir and framework detection
    else if (e.isFile() && /^(package\.json|[jt]sconfig.*\.json|.*\.config\.[cm]?[jt]s)$/.test(e.name)) fs.copyFileSync(e.name, path.join(dir, e.name));
  }
  const css = cfg.tailwind?.css;
  if (css && fs.existsSync(css)) { fs.mkdirSync(path.join(dir, path.dirname(css)), { recursive: true }); fs.copyFileSync(css, path.join(dir, css)); }
  const { port } = proxy.address();
  fs.writeFileSync(path.join(dir, "components.json"), JSON.stringify({ ...cfg, registries: { ...cfg.registries, "@homelab": `http://127.0.0.1:${port}/{name}.json` } }, null, 2));
  for (const pm of ["npm", "pnpm", "yarn", "bun"]) fs.writeFileSync(path.join(bin, pm), "#!/bin/sh\nexit 0\n", { mode: 0o755 }); // the scratch copy installs nothing
  // npx from the app root: it uses the app's own shadcn when that satisfies @4
  const { code, out } = await new Promise((resolve) => {
    child = spawn("npx", ["--yes", "shadcn@4", "add", ...names.map((n) => `@homelab/${n}`), "-y", "-c", dir], { env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", (e) => resolve({ code: -1, out: e.message }));
    child.on("close", (code) => resolve({ code, out }));
  });
  child = null;
  proxy.close();
  if (code !== 0) die(2, `npx shadcn@4 add (to hash what it installs for this app) failed (exit ${code}):\n${out.trim().split("\n").slice(-15).join("\n")}`);
  const files = (name) => (items.get(name)?.files ?? []).map((f) => {
    const p = landed(f);
    if (!fs.existsSync(path.join(dir, p))) die(2, `can't locate ${f.path} of ${name}: shadcn add did not write ${p} (check components.json aliases and the tsconfig paths)`);
    return [p, sha(fs.readFileSync(path.join(dir, p)))];
  });
  return files;
}

async function write() {
  const old = fs.existsSync(LOCK_FILE) ? readLock() : {};
  const index = await get("registry");
  if (!Array.isArray(index?.items)) die(2, `registry.json: items is missing`);
  // installed = an item with any of its files at the path shadcn add would write it to
  const installed = index.items.filter((it) => (it.files ?? []).some((f) => fs.existsSync(landed(f)))).map((it) => it.name).sort();
  if (!installed.length) die(2, `0 items: no @homelab registry file at the paths components.json's aliases give; ${LOCK_FILE} NOT written (install with npx shadcn@4 add @homelab/<item>)`);
  const files = await install(installed);
  const ejected = new Set((old.ejected ?? []).map((e) => e.path));
  const items = {}, missing = [];
  for (const name of installed) {
    const fl = files(name).sort(([a], [b]) => a.localeCompare(b));
    for (const [p] of fl) if (!fs.existsSync(p) && !ejected.has(p)) missing.push(`${p}: missing (item ${name})`);
    items[name] = { files: Object.fromEntries(fl) };
  }
  // the lock holds every file shadcn add installs, so --check would reject a lock written over a missing one
  if (missing.length) die(1, `${missing.length} drifted file(s); ${LOCK_FILE} NOT written: reinstall the item (npx shadcn@4 add @homelab/<item>) or eject the file with a reason\n  - ${missing.join("\n  - ")}`);
  const lock = { registry: TAG, theme: THEME ?? old.theme ?? null, accent: ACCENT ?? old.accent ?? null, items, ejected: old.ejected ?? [] };
  fs.writeFileSync(LOCK_FILE, JSON.stringify(lock, null, 2) + "\n");
  console.log(`ds-lock: wrote ${LOCK_FILE}: ${installed.length} items at ${TAG}`);
}

async function check() {
  const lock = readLock();
  if (lock.registry !== TAG) die(1, `lock is for ${lock.registry} but components.json pins ${TAG}: rerun ds-lock`);
  const ejected = new Map((lock.ejected ?? []).map((e) => [e.path, e.reason]));
  const names = Object.keys(lock.items ?? {});
  const drift = [];
  let ok = 0;
  const report = (p, why) => (ejected.has(p) ? console.log(`ejected: ${p} (${ejected.get(p)})`) : drift.push(`${p}: ${why}`));
  const files = names.length ? await install(names) : () => [];
  for (const name of names) {
    const theirs = new Map(files(name));
    for (const [p, hash] of theirs) {
      const mine = appHash(p);
      if (mine === null) report(p, `missing (item ${name})`);
      else if (mine !== hash) report(p, `differs from ${name} at ${TAG} as shadcn add installs it here`);
      else ok++;
    }
    for (const p of Object.keys(lock.items[name]?.files ?? {})) if (!theirs.has(p)) report(p, `locked, but item ${name} at ${TAG} has no such file`);
  }
  if (drift.length) die(1, `${drift.length} drifted file(s); upstream the change or eject it with a reason in ${LOCK_FILE}\n  - ${drift.join("\n  - ")}`);
  console.log(`ds-lock: ${ok} files match ${TAG}`);
}

await (CHECK ? check() : write());
