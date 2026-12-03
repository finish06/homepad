import postcss from 'postcss';
import { readTokenCss } from '../../src/test/tokenCss';
import { describe, expect, it } from 'vitest';

// #776 / #854 — the dark health chip label needs a little more than dark
// --v-muted to clear AA on the chip fill. It was a literal rgba in a
// `.dark .health-chip-label` rule, so a later change to --v-muted would have
// passed it by. It is a token now, set next to --v-muted. The contrast itself
// is pixel-checked in tests/browser-gate/health-triage.spec.ts.
// SPEC-design-system-v2-migration: the v15 names live in src/styles/hp-aliases.css
// (R2); the rules stay in index.css.
const root = postcss.parse(
  readTokenCss(),
);

describe('the health chip label colour is a token (#854)', () => {
  it('every rule for .health-chip-label sets its colour from a custom property', () => {
    const colours: string[] = [];
    root.walkRules((rule) => {
      if (!rule.selectors.some((s) => /\.health-chip-label\b/.test(s))) return;
      rule.walkDecls('color', (d) => {
        colours.push(d.value);
      });
    });
    // R4 (#872 review): the design system's one muted text token, as the meter
    // legend and the stamp beside it.
    expect(colours).toEqual(['var(--muted-foreground)']);
  });

  // SPEC-design-system-v2-migration R2 — v15 needed a lighter dark chip label
  // than --v-muted. Both now read the design system's one --muted-foreground,
  // which the registry lint holds to 4.5:1 on every surface it is painted on.
  it('the chip label token and --v-muted both read --muted-foreground', () => {
    const where: Record<string, string[]> = {};
    root.walkDecls(/^--v-muted(-chip)?$/, (d) => {
      (where[d.prop] ??= []).push(`${(d.parent as postcss.Rule).selector} ${d.value}`);
    });
    expect(where['--v-muted-chip']).toEqual([':root var(--muted-foreground)']);
    expect(where['--v-muted']).toEqual([':root var(--muted-foreground)']);
  });
});
