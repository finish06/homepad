import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { oklchToRgb, toHex, v2Token } from './v2-tokens';
import { sourceFiles, stripComments, stripFileComments } from './sources';

// SPEC-design-system-v2-migration R2 — the colour round's source contract:
// the alias layer (§10, deleted in R11), the flat ground and one glass bar (Caleb's decisions
// 1 and 2, §4.6), and the browser colour pinned to the theme (DS AC-R7's one
// per-app literal). The rendered colours are checked in the browser gate and
// the capture's axe run.

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const strip = (css: string) => stripComments(css, false);

// Whether a file sets color-scheme: a CSS declaration (not the
// prefers-color-scheme media feature), a style object or DOM write
// (colorScheme, setProperty('color-scheme')), a meta tag, or a Tailwind
// scheme-* utility. Comments don't count.
function setsColorScheme(file: string, text: string): boolean {
  const code = file.endsWith('.html') ? text.replace(/<!--[\s\S]*?-->/g, '') : stripFileComments(file, text);
  if (/(?<![\w-])color-scheme\s*:/.test(code)) return true;
  if (file.endsWith('.css')) return false;
  return (
    /\bcolorScheme\s*[:=]|['"]color-scheme['"]\s*,|name=["']color-scheme["']/.test(code) ||
    /(?<![\w-])(?:[\w-]+:)*scheme-(?:light|dark|normal|only-light|only-dark|light-dark)(?![\w-])/.test(code)
  );
}

// SPEC-design-system-v2-migration R11 — R2's alias layer (src/styles/hp-aliases.css,
// §10) is gone: every rule that read a v15 name reads the design system token
// it aliased, so nothing can declare or read the old names again.
const V15 = [
  '--sans', '--mono', '--r-panel', '--r-tile', '--r-ico', '--r-chip', '--r-pill',
  '--v-txt', '--v-muted', '--v-muted-chip', '--v-faint',
  '--v-up', '--v-up-strong', '--v-down', '--v-down-text', '--v-degraded', '--v-degraded-text', '--v-unknown', '--v-idle',
  '--v-glass', '--v-glass2', '--v-tile', '--v-chip', '--v-field', '--v-field-fill', '--v-sep',
  '--v-brd', '--v-tilebrd', '--v-chipbrd', '--v-rule', '--v-kbdbrd', '--v-tick-idle', '--v-legend-idle',
  '--v-hover', '--v-btnhover', '--v-focus-fill', '--v-hi', '--v-hi2', '--v-tilehi', '--v-ico-hi',
  '--accent-ui', '--accent-ui-ink', '--accent-ui-hover', '--accent-mid', '--accent-3', '--hp-accent', '--on-accent',
];

describe('the alias layer is gone (§10, R11)', () => {
  it('hp-tokens.css, the R1 font pin and hp-aliases.css are all deleted, and nothing imports them', () => {
    for (const f of ['hp-tokens.css', 'hp-r1-pins.css', 'hp-aliases.css']) {
      expect(existsSync(resolve(process.cwd(), `src/styles/${f}`)), f).toBe(false);
    }
    expect(read('src/index.css')).not.toMatch(/hp-tokens\.css|hp-r1-pins\.css|hp-aliases\.css/);
  });

  // The one scan for retired names (#883: accent-ui-contrast had a second
  // copy with its own comment handling; the accent names live here now).
  // A suffixed variant (--hp-accent-soft, --v-up-strong) is retired with its
  // name (#896): the scan matches the name and any -suffix, never a longer word.
  const retired = new RegExp(`(?<![\\w-])(?:${V15.join('|')})(?:-[\\w-]+)?(?![\\w-])`);
  it('the retired-name scan catches suffixed variants and not other names (self-test)', () => {
    for (const hit of ['var(--hp-accent)', 'var(--hp-accent-soft)', '--accent-ui-ink-2: red;', 'var(--v-up-strong)', "style={{ color: 'var(--on-accent-muted)' }}"]) {
      expect(hit.match(retired)?.[0], hit).toBeDefined();
    }
    for (const miss of ['var(--font-sans)', 'var(--font-mono)', 'var(--accent)', 'var(--accent-foreground)', 'var(--v-ups)', 'var(--x--sans)']) {
      expect(miss.match(retired)?.[0], miss).toBeUndefined();
    }
  });

  it('no source declares or reads a v15 alias name or a retired accent name', () => {
    for (const f of sourceFiles(resolve(process.cwd(), 'src'))) {
      const code = stripFileComments(f, read(f));
      expect(code.match(retired)?.[0], f.slice(process.cwd().length + 1)).toBeUndefined();
    }
  });

  it('color-scheme still flips with .dark (SPEC-ui-quick-wins AC-002), now in hp-compat.css, outside any layer (#883)', () => {
    const compat = strip(read('src/styles/hp-compat.css'));
    expect(compat).toMatch(/^:root \{\s*color-scheme: light;\s*\}/m);
    expect(compat).toMatch(/^\.dark \{\s*color-scheme: dark;\s*\}/m);
    // Unlayered: not inside the @layer base block (its body ends at the first
    // closing brace in column 0).
    const layered = compat.match(/@layer base \{[\s\S]*?\n\}/)![0];
    expect(layered).not.toMatch(/color-scheme/);
    // And nothing else sets it, so the move ranks it without changing
    // rendering: no other stylesheet, and no script, TSX or index.html (#896)
    // through a style, the DOM, a meta tag or a Tailwind scheme-* class.
    const others = [...sourceFiles(resolve(process.cwd(), 'src'), /\.(css|tsx?)$/), resolve(process.cwd(), 'index.html')]
      .filter((f) => !f.endsWith('hp-compat.css') && setsColorScheme(f, read(f)))
      .map((f) => f.slice(process.cwd().length + 1));
    expect(others).toEqual([]);
  });

  it('the color-scheme scan finds it in CSS, TSX, scripts and HTML (self-test)', () => {
    for (const [f, src] of [
      ['a.css', '.x { color-scheme: dark; }'],
      ['a.tsx', "<div style={{ colorScheme: 'dark' }} />"],
      ['a.tsx', '<html className="scheme-dark">'],
      ['a.tsx', '<div className="dark:scheme-dark" />'],
      ['a.ts', "document.documentElement.style.colorScheme = 'dark';"],
      ['a.ts', "root.style.setProperty('color-scheme', 'dark');"],
      ['index.html', '<meta name="color-scheme" content="light dark" />'],
    ]) {
      expect(setsColorScheme(f, src), `${f}: ${src}`).toBe(true);
    }
    for (const [f, src] of [
      ['a.tsx', "window.matchMedia('(prefers-color-scheme: dark)')"],
      ['index.html', '<meta name="theme-color" content="#111111" media="(prefers-color-scheme: dark)" />'],
      ['a.ts', '// `color-scheme` needs no JS at all'],
    ]) {
      expect(setsColorScheme(f, src), `${f}: ${src}`).toBe(false);
    }
  });

  it('status words read the -text tier, as the aliases mapped them', () => {
    const css = strip(read('src/index.css'));
    expect(css).toMatch(/\.health-chip\[data-sev='down'\] \.health-chip-n \{ color: var\(--danger-text\); \}/);
    expect(css).toMatch(/\.health-chip\[data-sev='degraded'\] \.health-chip-n \{ color: var\(--warning-text\); \}/);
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
