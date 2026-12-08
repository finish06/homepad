import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { contrast, oklchToRgb, v2Token, type Mode } from './v2-tokens';
import { ICON_SIZE } from '../../src/components/local/icons';
import { resolve } from 'node:path';

// v20 — Favorite ★ Touch Target & Contrast Fix (specs/v20-fav-star-a11y.md,
// closes Gitea #255). The per-tile ★ toggle (data-testid="tile-favorite",
// .app-grid-tool-fav) failed two design-system floors on the iPad (768px):
//   • hit area 34×34 < 44×44 (DESIGN-SYSTEM §9.3)         → AC-001
//   • default ☆ light-mode #94a3b8 = 2.56:1 < 3:1 on white → AC-003
//
// Kare's §8 fix (measured): keep the painted 34×34 button EXACTLY as-is and
// extend only the invisible hit area with a centered transparent
// `.app-grid-tool-fav::before` of 44×44 (0px glyph movement, hover pill + focus
// ring unchanged — AC-004), add `touch-action: manipulation`, and darken the
// resting light-mode color slate-400 → slate-500 (#64748b, 4.76:1 on white).
//
// jsdom has no layout, but it DOES resolve a single extracted rule's computed
// style (same trick as dark-tile-shadow.test.tsx / launcher-a11y.test.tsx), so
// we pull the real .app-grid-tool-fav rules out of src/index.css and assert.
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

// Extract a single CSS rule body by exact selector (first match). We match the
// selector followed by `{ … }` with no nested braces (these rules are flat).
function ruleBody(selector: string): string {
  const idx = css.indexOf(selector);
  expect(idx, `expected a CSS rule for \`${selector}\``).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', idx);
  const close = css.indexOf('}', open);
  expect(open).toBeGreaterThanOrEqual(0);
  expect(close).toBeGreaterThan(open);
  return css.slice(open + 1, close);
}

// Compute a property off an extracted rule body via a probe element + jsdom's
// getComputedStyle (jsdom normalizes hex → rgb()).
function computed(body: string, prop: string): string {
  const style = document.createElement('style');
  style.textContent = `.fav-a11y-probe { ${body} }`;
  document.head.appendChild(style);
  const el = document.createElement('div');
  el.className = 'fav-a11y-probe';
  document.body.appendChild(el);
  const value = getComputedStyle(el).getPropertyValue(prop);
  style.remove();
  el.remove();
  return value;
}

describe('v20 — favorite ★ touch target & contrast (#255)', () => {
  it('AC-001 — .app-grid-tool-fav::before extends the hit area to 44×44px', () => {
    // The transparent, centered ::before pseudo-element IS the button box, so a
    // pointer event anywhere in the 44×44 zone fires the button's onClick.
    const before = ruleBody('.app-grid-tool-fav::before');
    expect(computed(before, 'width')).toBe('44px');
    expect(computed(before, 'height')).toBe('44px');
    // Centered on the painted button so the glyph does not move (0px delta).
    expect(before).toMatch(/position:\s*absolute/);
    expect(before).toMatch(/translate\(-50%,\s*-50%\)/);
  });

  it('AC-001 — .app-grid-tool-fav declares touch-action: manipulation', () => {
    // Kills the 300ms double-tap-zoom delay so a corner tap fires instantly.
    // jsdom's getComputedStyle does not resolve `touch-action`, so assert the
    // declaration against the CSS source text.
    expect(ruleBody('.app-grid-tool-fav {')).toMatch(/touch-action:\s*manipulation/);
  });

  it('AC-002 — the visual glyph stays ≤20px (expanded area is transparent, not a bigger glyph)', () => {
    const body = ruleBody('.app-grid-tool-fav {');
    // SPEC-edit-mode-controls AC-032 — the glyph is an 18px icon now (the
    // tile size in the one icon set), not 16px text.
    expect(ICON_SIZE.tile).toBeLessThanOrEqual(20);
    expect(readFileSync(resolve(process.cwd(), 'src/grid/AppGrid.tsx'), 'utf8')).toMatch(/<StarIcon filled=\{fav\} size=\{ICON_SIZE\.tile\} \/>/);
    // Painted box unchanged at 34×34 → hover pill / focus ring geometry unchanged.
    expect(computed(body, 'width')).toBe('34px');
    expect(computed(body, 'height')).toBe('34px');
  });

  // SPEC-design-system-v2-migration R5 — the ★ reads v2 tokens, one rule per
  // state for both modes (the tokens flip), and its contrast is measured on the
  // grounds a tile can have: --background (the tile), --card (the group panel,
  // under a Not-monitored tile's transparent fill) and --danger-subtle (Down).
  const tok = (mode: Mode, name: string) => oklchToRgb(v2Token(mode, name));
  const GROUNDS = ['--background', '--card', '--danger-subtle'];

  it('AC-003 — the resting ☆ is --muted-foreground, at least 3:1 on every tile ground in both modes', () => {
    expect(ruleBody('.app-grid-tool-fav {')).toMatch(/color:\s*var\(--muted-foreground\)/);
    for (const mode of ['light', 'dark'] as const)
      for (const g of GROUNDS) expect(contrast(tok(mode, '--muted-foreground'), tok(mode, g)), `${mode} ${g}`).toBeGreaterThanOrEqual(3);
  });

  it('AC-004 — favorited is --warning-text (≥3:1), hover fills the button itself, focus is the theme ring', () => {
    // No .dark override is left to drift from the token.
    expect(css).not.toMatch(/\.dark \.app-grid-tool-fav[^{]*\{[^}]*color:/);
    expect(ruleBody('.app-grid-tool-fav.is-favorite {')).toMatch(/color:\s*var\(--warning-text\)/);
    for (const mode of ['light', 'dark'] as const)
      for (const g of GROUNDS) expect(contrast(tok(mode, '--warning-text'), tok(mode, g)), `${mode} ${g}`).toBeGreaterThanOrEqual(3);
    // Hover: the button's own fill (§3.1, one shape), shared with the other tile controls.
    expect(css).toMatch(/\.app-grid-tool-fav:hover,[\s\S]*?\{\s*background: var\(--accent\);\s*color: var\(--accent-foreground\);/);
    // Focus: theme-base's :focus-visible outline; no rule turns it off.
    expect(css).not.toMatch(/\.app-grid-tool-fav:focus-visible\s*\{[^}]*outline:\s*none/);
    // SPEC-edit-mode-controls AC-031 supersedes §8.3's resting 0.5: at half
    // strength the outline star fell under 3:1 (WCAG 1.4.11), so it rests at
    // full strength; the 3:1 above is what it shows.
    expect(computed(ruleBody('.app-grid-tool-fav {'), 'opacity') || '1').toBe('1');
  });
});
