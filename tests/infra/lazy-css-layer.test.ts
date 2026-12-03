import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// SPEC-design-system-v2-migration R1 (#867 review) — Tailwind 4 puts homepad's
// legacy rules in `@layer components` and the utilities in `@layer utilities`.
// A stylesheet a component imports (most ship in lazy chunks) must sit in the
// components layer too: unlayered CSS beats every layered rule whatever its
// specificity, so `.dark .settings-kv-value` (0,2,0, index.css) lost to the
// lazy `.settings-kv-value--warn` (0,1,0) and dark-mode values turned amber.
// In the same layer, specificity and order decide again, as under Tailwind 3.
const root = process.cwd();
const css = (dir: string): string[] =>
  readdirSync(resolve(root, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? css(`${dir}/${d.name}`) : d.name.endsWith('.css') ? [`${dir}/${d.name}`] : [],
  );

describe('component stylesheets', () => {
  // Imported by index.css (layered or token-only on purpose) or index.css itself.
  const entry = new Set(['src/index.css', ...[...readFileSync(resolve(root, 'src/index.css'), 'utf8').matchAll(/^@import "\.\/(styles\/[^"]+)";/gm)].map((m) => `src/${m[1]}`)]);
  const lazy = css('src').filter((f) => !entry.has(f));

  it('there are some to check', () => {
    expect(lazy.length).toBeGreaterThan(5);
  });
  for (const f of lazy) {
    it(`${f} is all inside one layer block (components)`, () => {
      const body = readFileSync(resolve(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').trim();
      // components, beside index.css's legacy rules; utilities only for a rule
      // that must beat a registry utility (household.css: the menu's z-50).
      expect(body.startsWith('@layer components {') || (f === 'src/accounts/household.css' && body.startsWith('@layer utilities {')), f).toBe(true);
      expect(body.endsWith('}'), f).toBe(true);
      // One top-level block: its closing brace is the last character.
      let depth = 0;
      let closedAt = -1;
      for (let i = 0; i < body.length; i++) {
        if (body[i] === '{') depth++;
        else if (body[i] === '}' && --depth === 0) {
          closedAt = i;
          break;
        }
      }
      expect(closedAt, f).toBe(body.length - 1);
    });
  }
});

// #867 review — the component stylesheets don't go through Lightning CSS
// (Tailwind 4 runs it only on files with its directives) and autoprefixer is
// gone, so they carry the -webkit- forms the browser baseline still needs
// (spec §4.2.1: Safari 16.4-17) by hand, in the same rule.
const NEEDS_WEBKIT = ['backdrop-filter', 'user-select', 'mask-image', 'mask-size', 'mask-position', 'mask-repeat', 'text-size-adjust', 'box-decoration-break'];
describe('component stylesheets carry their own vendor prefixes', () => {
  const entry = new Set(['src/index.css', ...[...readFileSync(resolve(root, 'src/index.css'), 'utf8').matchAll(/^@import "\.\/(styles\/[^"]+)";/gm)].map((m) => `src/${m[1]}`)]);
  for (const f of css('src').filter((x) => !entry.has(x))) {
    it(`${f}: every property Safari 16.4 needs prefixed has its -webkit- form in the same rule`, () => {
      const body = readFileSync(resolve(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const missing: string[] = [];
      for (const rule of body.matchAll(/\{([^{}]*)\}/g)) {
        for (const p of NEEDS_WEBKIT) {
          if (new RegExp(`(^|[;\\s])${p}\\s*:`).test(rule[1]) && !new RegExp(`-webkit-${p}\\s*:`).test(rule[1])) missing.push(p);
        }
      }
      expect(missing).toEqual([]);
    });
  }
});
