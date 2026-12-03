// homepad copy of Code/design-system v2.1.0 scripts/lint-spacing.test.mjs (DS spec AC-R6), unchanged below this
// line; SPEC-design-system-v2-migration R11 runs it in CI (.gitea/workflows/design-system.yml).
// node --test scripts/lint-spacing.test.mjs   (AC-R6; no dependencies). Each test lints files written into a temp dir, never the repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "lint-spacing.mjs");

// write { "rel/path": text } into a temp dir and lint it (paths default to the dir itself); cwd = the dir, so reports use rel paths
function lint(files, { args = [], paths = ["."] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ds-spacing-"));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  const r = spawnSync(process.execPath, [SCRIPT, ...args, ...paths], { cwd: dir, encoding: "utf8" });
  const lines = r.stdout.split("\n").filter((l) => /:\d+:\d+\s/.test(l));
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, lines };
}
const tsx = (cls) => ({ "App.tsx": `export const A = () => <div className="${cls}" />;\n` });
const css = (decl) => ({ "app.css": `.a {\n  ${decl};\n}\n` });
const flags = (files, text) => { const r = lint(files); assert.equal(r.code, 1, r.stdout + r.stderr); assert.ok(r.lines.some((l) => l.includes(text)), `expected a violation for ${text}:\n${r.stdout}`); return r; };
const passes = (files) => { const r = lint(files); assert.equal(r.code, 0, r.stdout + r.stderr); assert.deepEqual(r.lines, []); assert.match(r.stdout, /0 violations in 1 file/); };

test("arbitrary px spacing off the 4px grid is flagged with file:line:col", () => {
  const r = lint({ "App.tsx": `const x = 1;\nconst c = "flex p-[13px] gap-[7px]";\n` });
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.equal(r.lines.length, 2, r.stdout);
  assert.match(r.lines[0], /^App\.tsx:2:\d+\s+p-\[13px\]\s+\(13px is not a multiple of 4\)/);
  assert.match(r.lines[1], /^App\.tsx:2:\d+\s+gap-\[7px\]\s+\(7px is not a multiple of 4\)/);
  assert.equal(parseInt(r.lines[0].split(":")[2], 10), 'const c = "flex p-[13px]'.indexOf("p-[") + 1, "col is 1-based to the utility");
});

test("arbitrary px / rem spacing on the grid passes", () => passes(tsx("p-[12px] gap-[8px] p-[0.75rem] -m-[16px]")));

test("arbitrary rem spacing is converted at 16px/rem", () => {
  const r = flags(tsx("p-[0.3rem]"), "p-[0.3rem]");
  assert.match(r.lines[0], /4\.8px is not a multiple of 4/);
});

test("fractional scale steps are 2px multiples off the grid: flagged, with variants / ! / negatives", () => {
  const r = lint(tsx("px-2.5 gap-1.5 md:-mt-0.5 hover:!p-0.5"));
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.equal(r.lines.length, 4, r.stdout);
  for (const t of ["px-2.5", "gap-1.5", "md:-mt-0.5", "hover:!p-0.5"]) assert.ok(r.lines.some((l) => l.includes(t)), `${t} missing:\n${r.stdout}`);
  assert.ok(r.lines.find((l) => l.includes("px-2.5")).includes("fractional step = 10px"), r.stdout);
  assert.ok(r.lines.find((l) => l.includes("gap-1.5")).includes("fractional step = 6px"), r.stdout);
});

test("integer steps and keywords pass (p-px is a hairline)", () => passes(tsx("p-4 gap-2 -mx-3 p-px m-0 mx-auto inset-0 top-full space-y-6 data-[open]:pt-8")));

test("non-spacing utilities are not flagged", () => passes(tsx("w-[13px] text-[13px] h-2.5 size-1.5 rounded-[7px] leading-[13px]")));

test("calc() / var() / % arbitrary values and (--var) shorthand are not flagged", () => passes(tsx("p-[calc(100%-13px)] p-(--x) gap-[var(--g)] left-[13%]")));

test("#6 CSS: the inset-inline* and inset-block* longhands are checked like inset", () => {
  for (const prop of ["inset", "inset-inline", "inset-inline-start", "inset-inline-end", "inset-block", "inset-block-start", "inset-block-end"]) flags(css(`${prop}: 0 3px`), "3px");
  passes(css("inset-inline-start: 8px"));
});

test("CSS: raw px padding / margin / gap off the grid is flagged, shorthand terms included", () => {
  flags(css("padding: 0 13px"), "13px");
  flags(css("gap: 6px"), "6px");
  flags(css("padding-inline-start: 1px"), "1px");
  const r = flags({ "app.css": `.a { margin: 0; }\n.b {\n  row-gap: 10px;\n}\n` }, "10px");
  assert.match(r.lines[0], /^app\.css:3:\d+/);
  assert.match(r.lines[0], /10px is not a multiple of 4/);
});

test("CSS: on-grid values, calc(), comments and non-spacing properties pass", () => {
  passes(css("margin: -8px 4px"));
  passes(css("padding: calc(13px + 1rem)"));
  passes(css("gap: clamp(8px, 2vw, 13px)"));
  passes({ "app.css": `/* padding: 13px */\n.a {\n  border: 1px solid;\n  width: 13px;\n  margin: 0 /* 7px */ 8px;\n}\n` });
});

test("--advisory prints the same report and exits 0", () => {
  const files = { ...tsx("p-[13px]"), ...css("gap: 6px") };
  const strict = lint(files), adv = lint(files, { args: ["--advisory"] });
  assert.equal(strict.code, 1);
  assert.equal(adv.code, 0, adv.stdout + adv.stderr);
  assert.equal(adv.stdout, strict.stdout);
});

test("summary counts violations and files; exit 1", () => {
  const r = lint({ "a.tsx": `"p-[13px] gap-1.5"\n`, "b.css": `.b { gap: 6px; }\n`, "c.jsx": `"p-4"\n` });
  assert.equal(r.code, 1);
  assert.equal(r.lines.length, 3, r.stdout);
  assert.match(r.stdout, /3 violation\(s\) in 2 file\(s\)/);
});

test("directory recursion scans nested files and skips node_modules / dist / build / .git / public", () => {
  const bad = `"p-[13px]"\n`;
  const r = lint({ "src/ui/x.tsx": bad, "node_modules/pkg/y.js": bad, "dist/z.js": bad, "build/z.js": bad, ".git/z.js": bad, "public/z.html": bad, "notes.txt": bad });
  assert.equal(r.code, 1);
  assert.equal(r.lines.length, 1, r.stdout);
  assert.match(r.lines[0], /^src\/ui\/x\.tsx:1:/);
});

test("a single file path is linted directly", () => {
  const r = lint({ "a.tsx": `"p-[13px]"\n`, "b.tsx": `"gap-[7px]"\n` }, { paths: ["a.tsx"] });
  assert.equal(r.code, 1);
  assert.equal(r.lines.length, 1, r.stdout);
});

test("a missing path exits 2 naming it; no paths exits 2 with usage", () => {
  const r = lint({}, { paths: ["nope/here"] });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /nope\/here/);
  const u = lint({}, { paths: [] });
  assert.equal(u.code, 2);
  assert.match(u.stderr, /usage/i);
});
