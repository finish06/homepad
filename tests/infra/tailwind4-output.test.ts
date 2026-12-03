import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// SPEC-design-system-v2-migration R1 (#867 review) — Tailwind 4 compiles an
// arbitrary `…-[color-mix(…)]` value with a bare fallback outside
// `@supports (color: color-mix(…))`: bg-[color-mix(in_srgb,var(--x)_12%,transparent)]
// becomes `background-color: var(--x)` where color-mix is missing, a solid
// fill where the design meant a tint (the active gear drew its icon on its own
// colour). A colour mix goes in a stylesheet instead, where a browser without
// color-mix drops the declaration.
const root = process.cwd();
const files = (dir: string): string[] =>
  readdirSync(resolve(root, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? files(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) ? [`${dir}/${d.name}`] : [],
  );

// The bare form and the type-hinted one: -[color-mix(…)] and -[color:color-mix(…)].
const COLOR_MIX = /-\[(?:color:)?color-mix\([^\]]*\]/g;

describe('Tailwind 4 output', () => {
  it('the pattern catches both arbitrary forms', () => {
    for (const c of ['bg-[color-mix(in_srgb,var(--x)_12%,transparent)]', 'bg-[color:color-mix(in_srgb,var(--x)_12%,transparent)]'])
      expect(c.match(COLOR_MIX), c).not.toBeNull();
  });
  it('no component uses an arbitrary color-mix() utility', () => {
    const hits = files('src')
      .filter((f) => !f.startsWith('src/components/ui/'))
      .flatMap((f) => (readFileSync(resolve(root, f), 'utf8').match(COLOR_MIX) ?? []).map((m) => `${f}: ${m}`));
    expect(hits).toEqual([]);
  });
});
