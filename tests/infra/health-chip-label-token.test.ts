import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

// #776 / #854 — the dark health chip label needs a little more than dark
// --v-muted to clear AA on the chip fill. It was a literal rgba in a
// `.dark .health-chip-label` rule, so a later change to --v-muted would have
// passed it by. It is a token now, set next to --v-muted. The contrast itself
// is pixel-checked in tests/browser-gate/health-triage.spec.ts.
const root = postcss.parse(readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8'));

describe('the health chip label colour is a token (#854)', () => {
  it('every rule for .health-chip-label sets its colour from a custom property', () => {
    const colours: string[] = [];
    root.walkRules((rule) => {
      if (!rule.selectors.some((s) => /\.health-chip-label\b/.test(s))) return;
      rule.walkDecls('color', (d) => {
        colours.push(d.value);
      });
    });
    expect(colours).toEqual(['var(--v-muted-chip, var(--v-muted))']);
  });

  it('dark sets --v-muted-chip beside --v-muted, and light leaves it to --v-muted', () => {
    const where: Record<string, string[]> = {};
    root.walkDecls(/^--v-muted(-chip)?$/, (d) => {
      const sel = (d.parent as postcss.Rule).selector;
      (where[d.prop] ??= []).push(sel);
    });
    expect(where['--v-muted-chip']).toEqual(['.dark']);
    expect(where['--v-muted']).toEqual(expect.arrayContaining([':root', '.dark']));
  });
});
