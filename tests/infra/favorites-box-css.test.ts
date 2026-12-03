import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// SPEC-favorites-recents AC-013, AC-014, AC-015, AC-017 and #822 — the
// source half of Kare's 1.x and 2.x measurements (the browser gate measures
// the laid-out half, tests/browser-gate/favorites-box.spec.ts).
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Every declaration block whose selector list is exactly `selector`.
function rules(selector: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() === selector) out.push(m[2]);
  }
  return out;
}
function decl(selector: string, prop: string, nth = 0): string | undefined {
  const body = rules(selector)[nth];
  expect(body, `a rule for ${selector}`).toBeDefined();
  return new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+);`).exec(body!)?.[1].trim();
}

// WCAG relative luminance contrast of two #rrggbb colours.
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

describe('one star, one colour (Kare 1.2, #822, AC-014)', () => {
  // SPEC-design-system-v2-migration R5 — both stars read --warning-text, one
  // rule for both modes (the token flips; ≥3:1 on every tile ground is measured
  // in app-grid-fav-a11y.test.tsx). #822's reason stands: amber fill #f59e0b
  // failed 3:1 on white, so the star is the warning TEXT colour, not the fill.
  it('the favorited tile ★ is --warning-text, with no .dark override', () => {
    expect(decl('.app-grid-tool-fav.is-favorite', 'color')).toBe('var(--warning-text)');
    expect(rules('.dark .app-grid-tool-fav.is-favorite')).toEqual([]);
    expect(contrast('#f59e0b', '#ffffff')).toBeLessThan(3);
  });

  it('the box title ★ matches the tile ★ in light and in dark', () => {
    expect(decl('.app-grid-box-fav-star', 'color')).toBe('var(--warning-text)');
    expect(rules('.dark .app-grid-box-fav-star')).toEqual([]);
  });
});

describe('the title ★ takes the chevron slot (Kare 1.1, AC-013)', () => {
  it('fine pointer: the chevron box and margins', () => {
    for (const p of ['width', 'height', 'margin']) {
      expect(decl('.app-grid-box-fav-star', p)).toBe(decl('.app-grid-box-chevron', p));
    }
    expect(decl('.app-grid-box-fav-star', 'margin')).toBe('0 -4px 0 -6px');
  });

  it('Large density and coarse pointer: 44×44 with the chevron margins', () => {
    for (const p of ['width', 'height', 'margin']) {
      expect(decl("[data-density='large'] .app-grid-box-fav-star", p)).toBe(decl("[data-density='large'] .app-grid-box-chevron", p));
    }
    expect(css).toMatch(
      /@media \(pointer: coarse\)\s*\{\s*\.app-grid-box-fav-star\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*margin:\s*-10px -8px -10px -16px;/,
    );
  });
});

describe('the title ★ is not a control (Kare 1.4, AC-015)', () => {
  it('no pointer events, default cursor, no hover rule, no ::before hit area', () => {
    expect(decl('.app-grid-box-fav-star', 'pointer-events')).toBe('none');
    expect(decl('.app-grid-box-fav-star', 'cursor')).toBe('default');
    expect(css).not.toMatch(/\.app-grid-box-fav-star:hover/);
    expect(css).not.toMatch(/\.app-grid-box-fav-star::before/);
  });
});

describe('"Only you see this" (Kare 2.3, 2.4, AC-017)', () => {
  it('14px/20px, regular, #475569 in light (≥7:1 on white), --muted-foreground in dark', () => {
    expect(decl('.app-grid-box-only-you', 'font-size')).toBe('14px');
    expect(decl('.app-grid-box-only-you', 'line-height')).toBe('20px');
    expect(decl('.app-grid-box-only-you', 'font-weight')).toBe('400');
    expect(decl('.app-grid-box-only-you', 'color')).toBe('#475569');
    expect(contrast('#475569', '#ffffff')).toBeGreaterThanOrEqual(7);
    expect(decl('.dark .app-grid-box-only-you', 'color')).toBe('var(--muted-foreground)'); // R11: was the --v-muted alias
  });

  it('4px under the title row: the box gap (12px) less 8px', () => {
    expect(decl('.app-grid-box', 'gap')).toBe('12px');
    expect(decl('.app-grid-box-only-you', 'margin')).toBe('-8px 0 0');
  });

  it('the indent is the ★ slot laid out plus the 8px gap: 22px fine, 28px coarse or Large', () => {
    const laidOut = (margin: string, width: string) => {
      const [, right, , left] = margin.split(' ').map((v) => parseFloat(v));
      return parseFloat(width) + right + left;
    };
    const gap = parseFloat(decl('.app-grid-box-meta', 'gap')!);
    const fine = laidOut(decl('.app-grid-box-fav-star', 'margin')!, decl('.app-grid-box-fav-star', 'width')!) + gap;
    const large =
      laidOut(decl("[data-density='large'] .app-grid-box-fav-star", 'margin')!, decl("[data-density='large'] .app-grid-box-fav-star", 'width')!) + gap;
    expect(decl('.app-grid-box-only-you', 'padding-left')).toBe(`${fine}px`);
    expect(decl("[data-density='large'] .app-grid-box-only-you", 'padding-left')).toBe(`${large}px`);
    expect(css).toMatch(new RegExp(`@media \\(pointer: coarse\\)\\s*\\{[^@]*\\.app-grid-box-only-you\\s*\\{\\s*padding-left:\\s*${large}px;`));
  });
});
