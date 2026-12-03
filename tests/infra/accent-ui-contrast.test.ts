import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readTokenCss } from '../../src/test/tokenCss';
import { describe, expect, it } from 'vitest';
import { ACCENTS } from '../../src/theme/accent';

// SPEC-accent-ui AC-001–005, AC-008 (#724 Option B, #820; Kare's conditions 1,
// 3 and 4 in comment 21485). The accent now colours rings, pressed fills and
// primary buttons through `--accent-ui` / `--accent-ui-ink`, so every accent the
// picker offers must be safe in both modes. This suite resolves the tokens from
// the stylesheet the way the cascade does and measures them. An accent added
// to ACCENTS without passing tokens fails here (Kare 4).

// SPEC-design-system-v2-migration R1: the v15 token blocks moved to
// src/styles/hp-tokens.css; the rules stay in index.css.
const css = readTokenCss().replace(/\/\*[\s\S]*?\*\//g, '');

// Kare's measured box composites (#820): the rendered glass box per mode.
const BOX = { light: '#eaeef4', dark: '#131623' } as const;
type Mode = keyof typeof BOX;

type Vars = Record<string, string>;

function block(selector: string): Vars {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out: Vars = {};
  for (const m of css.matchAll(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`, 'g'))) {
    for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  }
  return out;
}

// All four selectors have equal or rising specificity in this source order
// (:root, .dark, [data-theme], then the mode-scoped [data-theme] blocks at
// 0,2,0 / 0,3,0), so a later merge wins, as in the browser.
function tokens(accent: string, mode: Mode): Vars {
  return {
    ...block(':root'),
    ...(mode === 'dark' ? block('.dark') : {}),
    ...block(`[data-theme="${accent}"]`),
    ...(mode === 'dark' ? block(`.dark[data-theme="${accent}"]`) : block(`:root:not(.dark)[data-theme="${accent}"]`)),
  };
}

type RGB = [number, number, number];

function hex(h: string): RGB {
  let s = h.replace('#', '');
  if (s.length === 3) s = [...s].map((c) => c + c).join('');
  expect(s, `not a hex colour: ${h}`).toMatch(/^[0-9a-f]{6}$/i);
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB;
}

const toHex = (c: RGB) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

// Resolves var() and `color-mix(in srgb, A P%, B)` (the only forms the tokens use).
function value(vars: Vars, name: string, depth = 0): string {
  expect(depth, `var() loop at ${name}`).toBeLessThan(10);
  const raw = vars[name];
  expect(raw, `${name} is not defined`).toBeDefined();
  return expr(vars, raw, depth);
}

function expr(vars: Vars, raw: string, depth: number): string {
  const v = raw.trim();
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  if (ref) return value(vars, ref[1], depth + 1);
  const mix = v.match(/^color-mix\(in srgb,\s*(.+?)\s+(\d+(?:\.\d+)?)%,\s*(.+)\)$/);
  if (mix) {
    const a = hex(expr(vars, mix[1], depth + 1));
    const b = hex(expr(vars, mix[3], depth + 1));
    const p = Number(mix[2]) / 100;
    return toHex([0, 1, 2].map((i) => a[i] * p + b[i] * (1 - p)) as RGB);
  }
  return v;
}

const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
function contrast(a: string, b: string): number {
  const [x, y] = [lum(hex(a)), lum(hex(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function lab(h: string): RGB {
  const [r, g, b] = hex(h).map(lin);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const Y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const Z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
const deltaE = (a: string, b: string) => {
  const p = lab(a);
  const q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

// §4.1 — the values Kare's thresholds were checked against.
const LIGHT_UI: Record<string, string> = {
  blue: '#2e63e0',
  teal: '#0f766e',
  green: '#0b7a4a',
  yellow: '#8a5a00',
  orange: '#b45309',
  red: '#b91c4a',
  pink: '#c0306e',
  purple: '#6a4fcf',
};

const cases = ACCENTS.flatMap((a) => (['light', 'dark'] as Mode[]).map((mode) => [a.id, mode] as const));

describe('SPEC-accent-ui — --accent-ui tokens are safe for every accent in both modes', () => {
  it('covers all eight picker accents', () => {
    expect(ACCENTS.map((a) => a.id).sort()).toEqual(Object.keys(LIGHT_UI).sort());
  });

  it.each(cases)('AC-001: %s / %s resolves --accent-ui, -ink and -hover to colours', (accent, mode) => {
    const t = tokens(accent, mode);
    for (const name of ['--accent-ui', '--accent-ui-ink', '--accent-ui-hover']) {
      expect(value(t, name)).toMatch(/^#[0-9a-f]{3,6}$/i);
    }
  });

  it.each(ACCENTS.map((a) => a.id))('AC-001: %s light uses the §4.1 value; dark uses its --hp-accent (was --accent)', (accent) => {
    expect(value(tokens(accent, 'light'), '--accent-ui').toLowerCase()).toBe(LIGHT_UI[accent]);
    const dark = tokens(accent, 'dark');
    expect(value(dark, '--accent-ui')).toBe(value(dark, '--hp-accent'));
  });

  it.each(cases)('AC-002: %s / %s ring is >=3:1 against the box (#820)', (accent, mode) => {
    const ui = value(tokens(accent, mode), '--accent-ui');
    expect(contrast(ui, BOX[mode]), `${accent} ${mode} ${ui} vs ${BOX[mode]}`).toBeGreaterThanOrEqual(3);
  });

  it.each(cases)('AC-003: %s / %s ink is >=4.5:1 on the fill and on its hover', (accent, mode) => {
    const t = tokens(accent, mode);
    const ink = value(t, '--accent-ui-ink');
    for (const fill of [value(t, '--accent-ui'), value(t, '--accent-ui-hover')]) {
      expect(contrast(ink, fill), `${accent} ${mode} ${ink} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(['light', 'dark'] as Mode[])('AC-004: red %s ring is not the DOWN colour (deltaE76 >= 15)', (mode) => {
    const t = tokens('red', mode);
    const ui = value(t, '--accent-ui');
    const down = value(t, '--v-down');
    expect(deltaE(ui, down), `${ui} vs ${down}`).toBeGreaterThanOrEqual(15);
  });

  it('AC-004: no accent block sets a status token (#352)', () => {
    for (const m of css.matchAll(/([^{}]*\[data-theme="[a-z]+"\][^{}]*)\{([^}]*)\}/g)) {
      expect(m[2], m[1].trim()).not.toMatch(/--v-(up|up-strong|down|degraded|unknown|idle)\s*:/);
    }
  });

  // #838/#847 review: the box is not the only surface. The grounds below are
  // read from the stylesheets where a rule paints them; Tailwind surfaces
  // (update banner bg-white / dark:bg-neutral-900) are listed by value.
  const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const changelog = read('src/app/changelog.css');
  function ground(src: string, selector: string): string {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = src.match(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{[^}]*?background(?:-color)?:\\s*(#[0-9a-f]{3,6})`, 'i'));
    expect(m, `no hex background on ${selector}`).not.toBeNull();
    return m![1];
  }
  const G = {
    menu: () => ground(css, '.dark .user-menu'),
    modal: (dark: boolean) => ground(css, dark ? '.dark .tile-edit-modal' : '.tile-edit-modal'),
    activeTab: (dark: boolean) => ground(css, dark ? '.dark .tile-icon-tab.is-active' : '.tile-icon-tab.is-active'),
    track: (dark: boolean) => ground(css, dark ? '.dark .tile-icon-tabs' : '.tile-icon-tabs'),
    changelog: (dark: boolean) => ground(changelog, dark ? '.dark .changelog-dialog' : '.changelog-dialog'),
  };
  const ringGrounds = (mode: Mode) => {
    const d = mode === 'dark';
    return [d ? '#171717' : '#ffffff', G.modal(d), G.activeTab(d), G.track(d), G.changelog(d), ...(d ? [G.menu()] : [])];
  };
  // Labels drawn in --accent-ui: tile edit tab, ghost button and scope pill;
  // the changelog version heading.
  const textGrounds = (mode: Mode) => {
    const d = mode === 'dark';
    return [G.modal(d), G.activeTab(d), G.changelog(d)];
  };

  it.each(cases)('AC-002: %s / %s ring is >=3:1 on the other surfaces it is drawn on', (accent, mode) => {
    const ui = value(tokens(accent, mode), '--accent-ui');
    for (const g of ringGrounds(mode)) expect(contrast(ui, g), `${accent} ${mode} ${ui} on ${g}`).toBeGreaterThanOrEqual(3);
  });

  it.each(cases)('AC-002: %s / %s accent labels are >=4.5:1 on their surfaces', (accent, mode) => {
    const ui = value(tokens(accent, mode), '--accent-ui');
    for (const g of textGrounds(mode)) expect(contrast(ui, g), `${accent} ${mode} ${ui} on ${g}`).toBeGreaterThanOrEqual(4.5);
  });

  it.each(cases)('AC-002: %s / %s selected changelog label is >=4.5:1 on its tint', (accent, mode) => {
    const ui = value(tokens(accent, mode), '--accent-ui');
    const d = mode === 'dark';
    const rule = changelog.match(new RegExp(`${d ? '\\.dark ' : '(?:^|\\n)[ \\t]*'}\\.changelog-version-btn\\.is-selected\\s*\\{([^}]*)\\}`));
    expect(rule).not.toBeNull();
    const pct = Number(rule![1].match(/background:\s*color-mix\(in srgb, var\(--accent-ui\) (\d+)%, transparent\)/)![1]) / 100;
    const a = hex(ui);
    const b = hex(G.changelog(d));
    const tint = toHex([0, 1, 2].map((i) => a[i] * pct + b[i] * (1 - pct)) as RGB);
    expect(contrast(ui, tint), `${accent} ${mode} ${ui} on ${tint}`).toBeGreaterThanOrEqual(4.5);
  });

  it.each(cases)('AC-008: %s / %s gear icon is >=3:1 on its 12%% tint over the box', (accent, mode) => {
    const ui = value(tokens(accent, mode), '--accent-ui');
    const a = hex(ui);
    const b = hex(BOX[mode]);
    const tint = toHex([0, 1, 2].map((i) => a[i] * 0.12 + b[i] * 0.88) as RGB);
    expect(contrast(ui, tint), `${accent} ${mode} ${ui} on ${tint}`).toBeGreaterThanOrEqual(3);
  });
});
