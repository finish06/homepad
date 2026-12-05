import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, oklchToRgb, v2Token, type Mode } from './v2-tokens';

// SPEC-accent-ui AC-001–005 carried forward by SPEC-design-system-v2-migration
// R2 (§4.5, §4.7). The picker is gone: homepad's chrome accent is the design
// system's indigo for everyone. R2 aliased `--accent-ui` / `--accent-ui-ink`
// to `--primary` / `--primary-foreground`; R11 rewrote every reader onto those
// v2 tokens and deleted the aliases.
// SPEC-accent-ui's guarantees still hold, now for the one accent, measured on
// the shipped utility + indigo values: a ring or pressed fill is ≥3:1 on every
// surface it sits on, ink on the fill is ≥4.5:1, and status never follows the
// accent (#352). The registry's token lint measures the same pairs upstream
// (DS spec Appendix B); this keeps homepad's own copy honest.

const rgb = (mode: Mode, name: string) => oklchToRgb(v2Token(mode, name));
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sources(p) : /\.(css|tsx?)$/.test(n) && !/\.(test|spec)\./.test(n) ? [p] : [];
  });
}

describe('one accent: the chrome reads indigo --primary (§4.7)', () => {
  it('nothing reads or declares the retired accent names; the alias file is gone (R11)', () => {
    expect(existsSync(resolve(process.cwd(), 'src/styles/hp-aliases.css'))).toBe(false);
    for (const f of sources(resolve(process.cwd(), 'src'))) {
      const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(code, f).not.toMatch(/--accent-ui|--accent-mid|--accent-3\b|--hp-accent|--on-accent/);
    }
  });

  // R11: the --accent-ui-hover alias became one homepad token, --hp-primary-hover
  // (hp-compat.css): light mixes toward --foreground, dark toward --background,
  // so the fill darkens in both and AC-003 below measures it. Every legacy
  // indigo hover reads that token. The danger variant (Discard / Replace,
  // which carry .library-add too) has its own, --hp-destructive-hover, and
  // outranks the indigo rules by specificity, not source order (#883).
  const compat = readFileSync(resolve(process.cwd(), 'src/styles/hp-compat.css'), 'utf8');
  // A hover fill as hp-compat.css writes it: color-mix in oklch, 85% of the
  // fill with 15% of the mode's mix target (--foreground light, --background dark).
  const hoverFill = (mode: Mode, fill: string) => {
    const parse = (v: string) => v.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/)!.slice(1).map(Number);
    const [L1, C1, H1] = parse(v2Token(mode, fill));
    const [L2, C2, H2] = parse(v2Token(mode, mode === 'light' ? '--foreground' : '--background'));
    // Hue as CSS mixes it: an achromatic end (C 0) has no hue, so the other
    // end's is used; otherwise along the shorter arc.
    let d = H2 - H1;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    const H = C2 === 0 ? H1 : C1 === 0 ? H2 : (H1 + 0.15 * d + 360) % 360;
    return oklchToRgb(`oklch(${0.85 * L1 + 0.15 * L2} ${0.85 * C1 + 0.15 * C2} ${H})`);
  };
  // The token's value in one mode block (`:root` or `.dark`) of hp-compat.css.
  const tokenIn = (block: ':root' | '.dark', name: string) => {
    const body = compat.match(new RegExp(`^${block.replace('.', '\\.')} \\{([^}]*)\\}`, 'm'))![1];
    return body.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
  };
  it('one hover token per fill, darker in both modes: toward --foreground in light, --background in dark', () => {
    expect(tokenIn(':root', '--hp-primary-hover')).toBe('color-mix(in oklch, var(--primary) 85%, var(--foreground))');
    expect(tokenIn('.dark', '--hp-primary-hover')).toBe('color-mix(in oklch, var(--primary) 85%, var(--background))');
    expect(tokenIn(':root', '--hp-destructive-hover')).toBe('color-mix(in oklch, var(--destructive) 85%, var(--foreground))');
    expect(tokenIn('.dark', '--hp-destructive-hover')).toBe('color-mix(in oklch, var(--destructive) 85%, var(--background))');
    const inline = [...css.matchAll(/:hover \{\s*background: color-mix\(in oklch, var\(--(?:primary|destructive)\)/g)];
    expect(inline, 'hover fills read the tokens, not their own mix').toEqual([]);
    const users = [...css.matchAll(/\n {2}([^\n{]+:hover) \{\s*background: var\(--hp-primary-hover\);/g)].map((m) => m[1]);
    expect(users).toEqual(['.library-add:not(:disabled):hover', '.iframe-overlay-fallback-open:hover']);
  });

  it('the danger variant: --destructive, its own darker hover, never while disabled, by specificity (#883)', () => {
    expect(css).toMatch(/\n {2}\.settings-danger-btn,\n {2}\.library-add\.settings-danger-btn \{\s*background: var\(--destructive\);\s*color: var\(--destructive-foreground\);\s*\}/);
    expect(css).toMatch(/\n {2}\.library-add\.settings-danger-btn:not\(:disabled\):hover \{\s*background: var\(--hp-destructive-hover\);/);
    expect(css, 'no shared hover excludes the danger variant').not.toMatch(/:not\(\.settings-danger-btn\)/);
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
    // is ≥4.5:1 too. The hover fill is computed as the rules write it:
    // color-mix in oklch, 85% --primary with 15% of the mode's mix target.
    it(`AC-003 (${mode}): ink on the hover fill is ≥4.5:1`, () => {
      expect(contrast(rgb(mode, '--primary-foreground'), hoverFill(mode, '--primary'))).toBeGreaterThanOrEqual(4.5);
    });
    // #883: the danger variant's fill and hover, the same way.
    it(`danger (${mode}): white ink on --destructive and on its hover fill is ≥4.5:1, and the hover is darker`, () => {
      const ink = rgb(mode, '--destructive-foreground');
      expect(contrast(ink, rgb(mode, '--destructive'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink, hoverFill(mode, '--destructive'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink, hoverFill(mode, '--destructive'))).toBeGreaterThan(contrast(ink, rgb(mode, '--destructive')));
    });
    // #883: the wordmark is text, so it reads --link and clears 4.5:1 on the
    // page and on the top bar's solid fallback (--card).
    it(`wordmark (${mode}): --link text is ≥4.5:1 on --background and --card`, () => {
      expect(css).toMatch(/\n {2}\.wordmark \{[^}]*color: var\(--link\);/);
      expect(css, 'one wordmark rule for both modes').not.toMatch(/\.dark \.wordmark/);
      for (const ground of ['--background', '--card']) {
        expect(contrast(rgb(mode, '--link'), rgb(mode, ground)), ground).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`AC-004 (${mode}): status is not the accent (#352)`, () => {
      for (const status of ['--success', '--warning', '--danger']) {
        expect(v2Token(mode, status), status).not.toBe(v2Token(mode, '--primary'));
      }
    });
  }
});
