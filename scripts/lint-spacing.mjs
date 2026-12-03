#!/usr/bin/env node
// homepad copy of Code/design-system v2.1.0 scripts/lint-spacing.mjs (DS spec AC-R6), unchanged below this
// line; SPEC-design-system-v2-migration R11 runs it in CI (.gitea/workflows/design-system.yml).
// AC-R6 spacing gate: padding, margin and gap stay on the 4px grid (Tailwind v4 `--spacing: 0.25rem`, SPEC §2.1.4).
//   node scripts/lint-spacing.mjs [--advisory] <path>…   each path a file or a directory (recursed; skips node_modules,
//   dist, build, .git, public). Directories yield .css + class-bearing sources (.tsx .jsx .ts .js .html .mdx); a file named
//   explicitly is always scanned (as CSS when it ends in .css).
// Rules:
//   1. Tailwind classes (any scanned file, @apply included): spacing utilities (p/px/py/pt/pr/pb/pl/ps/pe, m… and -m…,
//      gap(-x|-y), space-x/y, inset(-x|-y), top/right/bottom/left/start/end, scroll-m…/scroll-p…), with any variants
//      (`md:`, `data-[x]:`…) and `!` before or after. `-[Npx]` / `-[Nrem]` (16px/rem) must be a multiple of 4; other
//      arbitrary values (calc(), var(), %, theme()) and `-(--var)` are not judged.
//      Fractional scale steps (`p-0.5`, `gap-1.5`, `px-2.5`) are flagged: AC-R6 (1) says every scale utility is a multiple
//      of 4, which only holds for integer steps; a .5 step is 2px (6px, 10px…) and off the grid, so this gate reads AC-R6
//      as rejecting them. Integer steps and px/0/auto/full keywords pass (`p-px` = 1px hairline).
//   2. CSS: padding*, margin*, gap, row-gap, column-gap, inset and inset-inline*/inset-block* declarations whose value has a
//      raw `Npx` term (shorthand lists too) that isn't a multiple of 4 (0 and negatives fine; 1px is NOT exempt: hairlines are
//      border, not spacing). Anything inside parentheses (calc/clamp/min/max, var fallbacks) and /* comments */ are skipped.
// Output: `path:line:col  <text>  (<why>)` per violation, then `N violation(s) in M file(s)` (M = offending files), or
// `0 violations in M file(s)` (M = files scanned).
// Exit codes: 0 clean (or --advisory: always 0, same report), 1 a violation, 2 usage error or a path that doesn't exist.
import fs from "node:fs";
import path from "node:path";

const SKIP = new Set(["node_modules", "dist", "build", ".git", "public"]);
const EXT = new Set([".css", ".tsx", ".jsx", ".ts", ".js", ".html", ".mdx"]);
const PROP = String.raw`(?:p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|top|right|bottom|left|start|end|scroll-[mp][xytrblse]?)`;
// [variants][!][-]prop-value[!]   variant = md: | data-[x]: | [&>*]:   value = [arbitrary] | (--var) | scale step / keyword
const UTIL = new RegExp(String.raw`(?<![\w\-:\[\]!/.@#$])(?:[\w-]*(?:\[[^\]\s]*\])?[\w-]*:)*!?-?${PROP}-(\[[^\]\s]+\]|\([^)\s]+\)|[\w.]+)!?(?![\w.\-\[\]!])`, "g");
const DECL = /(?<![\w.-])((?:padding|margin)(?:-[a-z-]+)?|gap|row-gap|column-gap|inset(?:-(?:inline|block)(?:-(?:start|end))?)?)\s*:\s*([^;{}]+)/g;
const PX = /(?<![\w.-])(-?\d*\.?\d+)px\b/g;

const args = process.argv.slice(2), ADVISORY = args.includes("--advisory"), paths = args.filter((a) => a !== "--advisory");
if (!paths.length || paths.some((p) => p.startsWith("--"))) {
  console.error("usage: node scripts/lint-spacing.mjs [--advisory] <file-or-dir>…");
  process.exit(2);
}
for (const p of paths) if (!fs.existsSync(p)) { console.error(`lint-spacing: no such file or directory: ${p}`); process.exit(2); }

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((e) => {
  const f = path.join(dir, e.name);
  return e.isDirectory() ? (SKIP.has(e.name) ? [] : walk(f)) : e.isFile() && EXT.has(path.extname(e.name)) ? [f] : [];
});
const files = paths.flatMap((p) => (fs.statSync(p).isDirectory() ? walk(p) : [p]));

const round = (n) => +n.toFixed(4);
const offGrid = (px) => (round(px) % 4 !== 0 ? `${round(px)}px is not a multiple of 4` : null);
// why a utility value is off the grid, or null
function judge(value) {
  if (value.startsWith("[")) {
    const m = /^\[(-?\d*\.?\d+)(px|rem)\]$/.exec(value);
    return m ? offGrid(Math.abs(m[1] * (m[2] === "rem" ? 16 : 1))) : null;
  }
  return /^\d+\.\d+$/.test(value) && !Number.isInteger(+value) ? `fractional step = ${round(value * 4)}px` : null;
}
// same-length mask so indexes (and so line:col) survive
const blank = (s) => s.replace(/[^\n]/g, " ");
const mask = (s) => { for (let prev; prev !== s;) { prev = s; s = s.replace(/\([^()]*\)/g, blank); } return s; };

const out = [];
let bad = 0;
for (const file of files) {
  let text = fs.readFileSync(file, "utf8");
  const isCss = path.extname(file) === ".css";
  if (isCss) text = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  const hits = [];
  for (const m of text.matchAll(UTIL)) { const why = judge(m[1]); if (why) hits.push([m.index, m[0], why]); }
  if (isCss) for (const d of text.matchAll(DECL)) {
    const start = d.index + d[0].length - d[2].length;
    for (const t of mask(d[2]).matchAll(PX)) { const why = offGrid(Math.abs(+t[1])); if (why) hits.push([start + t.index, `${d[1]}: ${d[2].trim().replace(/\s+/g, " ")}`, why]); }
  }
  if (hits.length) bad++;
  for (const [i, what, why] of hits.sort((a, b) => a[0] - b[0])) {
    const before = text.slice(0, i).split("\n");
    const rel = path.relative(process.cwd(), file);
    out.push(`${rel.startsWith("..") ? path.resolve(file) : rel}:${before.length}:${before.at(-1).length + 1}  ${what}  (${why})`);
  }
}
console.log([...out, out.length ? `${out.length} violation(s) in ${bad} file(s)` : `0 violations in ${files.length} file(s)`].join("\n"));
process.exit(out.length && !ADVISORY ? 1 : 0);
