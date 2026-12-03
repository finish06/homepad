import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { oklchToRgb, toHex, v2Token } from './v2-tokens';

// SPEC-design-system-v2-migration R2 — the colour round's source contract:
// the alias layer (§10), the flat ground and one glass bar (Caleb's decisions
// 1 and 2, §4.6), and the browser colour pinned to the theme (DS AC-R7's one
// per-app literal). The rendered colours are checked in the browser gate and
// the capture's axe run.

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('the alias layer (§10)', () => {
  const aliases = strip(read('src/styles/hp-aliases.css'));
  // The :root block's declarations (the .dark block restates one, below).
  const rootBlock = aliases.split(/^\.dark \{/m)[0];
  const decls = [...rootBlock.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => ({ name: m[1], value: m[2].trim() }));

  it('replaces hp-tokens.css and the R1 font pin', () => {
    expect(existsSync(resolve(process.cwd(), 'src/styles/hp-tokens.css'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/styles/hp-r1-pins.css'))).toBe(false);
    const css = read('src/index.css');
    expect(css).toContain('@import "./styles/hp-aliases.css";');
    expect(css).not.toMatch(/hp-tokens\.css|hp-r1-pins\.css/);
  });

  it('every alias reads a design system token: no hex, rgb() or oklch() literal', () => {
    // 40 aliases: the v15 names something still reads (#868 review dropped
    // seven nobody read; R11 deletes the rest with their readers).
    expect(decls.length).toBeGreaterThanOrEqual(40);
    for (const d of decls) {
      expect(d.value, d.name).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|oklch\(|hsla?\(/i);
      // var() of a v2 token, a color-mix of them, the four glass highlights
      // (a solid card has none) or the pill radius.
      expect(d.value, d.name).toMatch(/^(var\(--[\w-]+\)|color-mix\(in oklch, var\(--[\w-]+\) \d+%, var\(--[\w-]+\)\)|transparent|9999px)$/);
    }
  });

  // Under .dark: color-scheme, and the hover fill's mix target (#868 review:
  // the dark hover mixes toward the dark ground so it darkens, keeping the
  // white ink >=4.5:1; accent-ui-contrast AC-003 measures it).
  it('declares each name once, in one :root block; only color-scheme and the hover mix flip under .dark', () => {
    const names = decls.map((d) => d.name);
    expect(new Set(names).size).toBe(names.length);
    expect(
      aliases.match(/^\.dark \{\s*color-scheme: dark;\s*--accent-ui-hover: color-mix\(in oklch, var\(--primary\) 85%, var\(--background\)\);\s*\}/m),
    ).not.toBeNull();
  });

  it('maps the status family by use: solid marks to the fill, words to -text', () => {
    const v = Object.fromEntries(decls.map((d) => [d.name, d.value]));
    expect(v['--v-up']).toBe('var(--success)');
    expect(v['--v-up-strong']).toBe('var(--success-text)');
    expect(v['--v-down']).toBe('var(--danger)');
    expect(v['--v-down-text']).toBe('var(--danger-text)');
    expect(v['--v-degraded']).toBe('var(--warning)');
    expect(v['--v-degraded-text']).toBe('var(--warning-text)');
    expect(v['--accent-ui']).toBe('var(--primary)');
    expect(v['--v-faint']).toBe('var(--muted-foreground)');
  });
});

describe('flat ground, glass on the top bar only (decisions 1 and 2)', () => {
  const css = strip(read('src/index.css')).split(/^@theme inline/m)[0];
  it('the page ground is --background, with no blobs, grain or gradient', () => {
    const surface = css.match(/\.app-surface \{([^}]*)\}/)![1];
    expect(surface.trim()).toBe('background: var(--background);');
    expect(css).not.toMatch(/\.dark \.app-surface/);
    expect(css).not.toMatch(/--accent-1|--accent-2|--bg-1|--bg-2|feTurbulence/);
  });

  it('no stylesheet rule blurs what is behind it: the header is the only glass', () => {
    // R10 deleted src/app/changelog.css (the changelog is the registry dialog).
    const sheets = ['src/index.css', 'src/app/glance.css', 'src/accounts/household.css', 'src/library/server-settings.css', 'src/widgets/widget-admin.css', 'src/library/library-dup.css', 'src/library/backup/backup-import.css'];
    for (const f of sheets) {
      const rules = strip(read(f)).split(/^@theme inline/m)[0];
      const blurs = [...rules.matchAll(/backdrop-filter:\s*([^;]+);/g)].map((m) => m[1].trim()).filter((v) => v !== 'none');
      expect(blurs, f).toEqual([]);
    }
    // R3: the bar inside the sticky header is theme-base's `.glass` (the
    // --glass-* tokens, blur and saturate); the header itself is transparent.
    const header = read('src/app/AppHeader.tsx');
    // The header lets clicks through around the bar; the bar takes them.
    expect(header).toMatch(/<header data-testid="app-header" className="pointer-events-none sticky top-0 z-20 [^"]*">/);
    expect(header).toMatch(/className=\{`\$\{CONTENT_WIDTH\} glass pointer-events-auto flex /);
    expect(read('src/styles/homelab-base.css')).toMatch(/\.glass \{[\s\S]*?backdrop-filter: blur\(var\(--glass-blur\)\) saturate\(var\(--glass-saturate\)\);/);
  });

  it('the widget slots, group panels and sign-in card are solid cards', () => {
    expect(css.match(/\n {2}\.widget \{([^}]*)\}/)![1]).toMatch(/background: var\(--card\);/);
    expect(css.match(/\n {2}\.app-grid-box \{([\s\S]*?)\n {2}\}/)![1]).toMatch(/background: var\(--card\);/);
    // R9: the sign-in card is the registry card (bg-card), not a legacy rule.
    expect(read('src/app/authCard.tsx')).toMatch(/import \{ Card \} from '@\/components\/ui\/card';/);
    expect(css).not.toMatch(/\n {2}\.auth-card \{/);
  });
});

describe('the browser colour follows the ground (§4.6, DS AC-R7 exception)', () => {
  const light = toHex(oklchToRgb(v2Token('light', '--background')));
  const dark = toHex(oklchToRgb(v2Token('dark', '--background')));
  it('utility --background is #f9f9f9 light and #111111 dark in sRGB', () => {
    expect([light, dark]).toEqual(['#f9f9f9', '#111111']);
  });
  // #868 review: one pre-JS value per OS theme, so a dark-mode user on a slow
  // connection doesn't see a light bar over the dark page; the manifest's
  // splash and bar agree (the light default an installed app opens with).
  it('index.html\'s static theme-color is --background per OS theme; the manifest splash matches its bar', () => {
    const html = read('index.html');
    expect(html).toContain(`<meta name="theme-color" content="${light}" media="(prefers-color-scheme: light)" />`);
    expect(html).toContain(`<meta name="theme-color" content="${dark}" media="(prefers-color-scheme: dark)" />`);
    const m = JSON.parse(read('public/manifest.webmanifest'));
    expect(m.theme_color).toBe(light);
    expect(m.background_color).toBe(light);
  });
  it('the body paints the theme, not Tailwind palette greys', () => {
    expect(read('index.html')).toContain('<body class="bg-background text-foreground">');
  });
});
