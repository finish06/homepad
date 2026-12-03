import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, oklchToRgb, v2Token, type Mode } from './v2-tokens';

// SPEC-accent-ui AC-001–005 carried forward by SPEC-design-system-v2-migration
// R2 (§4.5, §4.7). The picker is gone: homepad's chrome accent is the design
// system's indigo for everyone, and `--accent-ui` / `--accent-ui-ink` are
// aliases of `--primary` / `--primary-foreground` until R11 removes them.
// SPEC-accent-ui's guarantees still hold, now for the one accent, measured on
// the shipped utility + indigo values: a ring or pressed fill is ≥3:1 on every
// surface it sits on, ink on the fill is ≥4.5:1, and status never follows the
// accent (#352). The registry's token lint measures the same pairs upstream
// (DS spec Appendix B); this keeps homepad's own copy honest.

const aliases = readFileSync(resolve(process.cwd(), 'src/styles/hp-aliases.css'), 'utf8');
const alias = (name: string) => aliases.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
const rgb = (mode: Mode, name: string) => oklchToRgb(v2Token(mode, name));

describe('one accent: --accent-ui reads indigo --primary (§4.7)', () => {
  it('the aliases', () => {
    expect(alias('--accent-ui')).toBe('var(--primary)');
    expect(alias('--accent-ui-ink')).toBe('var(--primary-foreground)');
    expect(alias('--accent-ui-hover')).toBe('color-mix(in oklch, var(--primary) 85%, var(--foreground))');
    // Dark mixes toward the dark ground instead, so hover darkens there too.
    expect(aliases).toMatch(/\.dark \{[^}]*--accent-ui-hover: color-mix\(in oklch, var\(--primary\) 85%, var\(--background\)\);/);
  });

  it('--primary is indigo-9 in both modes (DS Appendix A, utility+homepad)', () => {
    expect(v2Token('light', '--primary')).toBe('oklch(0.544 0.191 267)');
    expect(v2Token('dark', '--primary')).toBe('oklch(0.544 0.191 267)');
  });

  for (const mode of ['light', 'dark'] as Mode[]) {
    it(`AC-001 (${mode}): a ring or pressed fill is ≥3:1 on every ground it sits on`, () => {
      for (const ground of ['--background', '--card', '--popover', '--muted']) {
        expect(contrast(rgb(mode, '--primary'), rgb(mode, ground)), ground).toBeGreaterThanOrEqual(3);
      }
    });
    it(`AC-002 (${mode}): ink on the fill is ≥4.5:1`, () => {
      expect(contrast(rgb(mode, '--primary-foreground'), rgb(mode, '--primary'))).toBeGreaterThanOrEqual(4.5);
    });
    // SPEC-accent-ui AC-003, restored (#868 review): the ink on the HOVER fill
    // is ≥4.5:1 too. The hover fill is computed as the alias writes it:
    // color-mix in oklch, 85% --primary with 15% of the mode's mix target.
    it(`AC-003 (${mode}): ink on the hover fill is ≥4.5:1`, () => {
      const parse = (v: string) => v.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/)!.slice(1).map(Number);
      const [L1, C1, H1] = parse(v2Token(mode, '--primary'));
      const [L2, C2, H2] = parse(v2Token(mode, mode === 'light' ? '--foreground' : '--background'));
      // An achromatic end (C 0) has no hue: CSS takes the other end's hue.
      const H = C2 === 0 ? H1 : 0.85 * H1 + 0.15 * H2;
      const hover = oklchToRgb(`oklch(${0.85 * L1 + 0.15 * L2} ${0.85 * C1 + 0.15 * C2} ${H})`);
      expect(contrast(rgb(mode, '--primary-foreground'), hover)).toBeGreaterThanOrEqual(4.5);
    });
    it(`AC-004 (${mode}): status is not the accent (#352)`, () => {
      for (const status of ['--success', '--warning', '--danger']) {
        expect(v2Token(mode, status), status).not.toBe(v2Token(mode, '--primary'));
      }
    });
  }
});
