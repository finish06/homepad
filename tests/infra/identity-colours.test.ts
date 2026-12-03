import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IDENTITY_DOT, IDENTITY_LABEL } from '../../src/components/local/avatar';
import { ACCENTS } from '../../src/theme/accent';
import { contrast, oklchToRgb, v2Token, type Mode } from './v2-tokens';

// SPEC-design-system-v2-migration §5 (R3) — a person's colour comes from
// src/styles/hp-identity.css. The Avatar and the IdentityDot read its custom
// properties through utility classes, so a stylesheet that is never imported
// paints every avatar transparent with no error anywhere (it happened on the
// R3 branch, found in R8). The computed fill is checked in the browser too
// (tests/browser-gate/top-bar-r3.spec.ts).

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const css = read('src/styles/hp-identity.css');
const decl = (name: string) => {
  const m = css.match(new RegExp(`${name}:\\s*([^;]+);`));
  expect(m, name).not.toBeNull();
  return m![1].trim();
};

describe('identity colours', () => {
  // #869 review: one person, one colour. Accounts and the kid editor paint the
  // identity colour the header does, and the picker names the hue it shows.
  it('every surface paints the identity colour, and names the hue it shows', () => {
    // R8: Accounts and the kid editor draw the Avatar / IdentityDot classes,
    // the same ones as the header (no separate swatch helper any more).
    for (const { id } of ACCENTS) {
      expect(IDENTITY_DOT[id]).toBe(`bg-(--identity-${id})`);
      expect(IDENTITY_LABEL[id]).toBe(ACCENTS.find((a) => a.id === id)!.label);
    }
    const hue = Object.fromEntries(ACCENTS.map((a) => [a.id, a.label]));
    expect(hue).toEqual({ blue: 'Blue', teal: 'Cyan', green: 'Teal', yellow: 'Lime', orange: 'Brown', red: 'Plum', pink: 'Pink', purple: 'Violet' });
    for (const { id, label } of ACCENTS) expect(css).toMatch(new RegExp(`--identity-${id}:[^;]*;\\s*/\\* ${label.toLowerCase()}`));
  });

  it('the entry stylesheet imports hp-identity.css', () => {
    expect(read('src/index.css')).toMatch(/^@import "\.\/styles\/hp-identity\.css";$/m);
  });

  it('every stored colour id has a fill, its initials colour and a name (R8)', () => {
    for (const { id } of ACCENTS) {
      expect(css, id).toMatch(new RegExp(`--identity-${id}:`));
      expect(css, id).toMatch(new RegExp(`--identity-${id}-fg:`));
      expect(IDENTITY_DOT[id]).toBe(`bg-(--identity-${id})`);
      expect(IDENTITY_LABEL[id]).toMatch(/^[A-Z][a-z]+$/);
    }
  });

  for (const { id } of ACCENTS) {
    it(`${id}: initials ≥4.5:1 on the fill; the fill ≥3:1 on every ground, light and dark`, () => {
      const fill = oklchToRgb(decl(`--identity-${id}`));
      expect(contrast(oklchToRgb(decl(`--identity-${id}-fg`)), fill)).toBeGreaterThanOrEqual(4.5);
      for (const mode of ['light', 'dark'] as Mode[]) {
        for (const ground of ['--background', '--card', '--popover', '--muted']) {
          const g = oklchToRgb(v2Token(mode, ground));
          expect(contrast(fill, g), `${mode} ${ground}`).toBeGreaterThanOrEqual(3);
        }
      }
    });
  }
});
