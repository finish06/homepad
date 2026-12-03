import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// v21 — Tile Edit Modal a11y MEASUREMENT gate (spec §8.6, Kare), carried into
// SPEC-design-system-v2-migration R6. The dialog shell, its header, footer,
// buttons and its own fields are registry components now (FormDialog, Button,
// Field, Input): their 44px coarse floor and their tokens come from theme-base
// and are measured in the browser gate. What is left in index.css is the icon
// panel and the field / button classes the widget editor inside the dialog
// still uses; this pins those to the registry's sizes and tokens. jsdom has no
// layout, but it resolves a single extracted rule's computed style.
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
const strip = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '');

function ruleBody(selector: string): string {
  const idx = css.indexOf(selector);
  expect(idx, `expected a CSS rule for \`${selector}\``).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', idx);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

function computed(body: string, prop: string): string {
  const style = document.createElement('style');
  style.textContent = `.tile-a11y-probe { ${body} }`;
  document.head.appendChild(style);
  const el = document.createElement('div');
  el.className = 'tile-a11y-probe';
  document.body.appendChild(el);
  const value = getComputedStyle(el).getPropertyValue(prop);
  style.remove();
  el.remove();
  return value;
}

// The coarse-pointer block that lifts a class to 44px.
function coarseMinHeight(cls: string): string | undefined {
  for (const m of css.matchAll(/@media \(pointer: coarse\) \{([\s\S]*?)\n {2}\}/g)) {
    const rule = m[1].match(new RegExp(`\\.${cls}[^{]*\\{([^}]*)\\}`));
    if (rule) return rule[1].match(/min-height:\s*([^;]+);/)?.[1];
  }
  return undefined;
}

describe('R6 — the dialog shell is the registry dialog', () => {
  it('no legacy scrim, card, header, close or footer rule is left', () => {
    for (const sel of ['.tile-edit-overlay', '.tile-edit-modal', '.tile-edit-header', '.tile-edit-close', '.tile-edit-body', '.tile-edit-actions', '.tile-edit-btn-primary', '.tile-edit-btn-ghost', '.tile-edit-btn-danger-outline']) {
      expect(strip(css), sel).not.toMatch(new RegExp(`\\${sel}\\s*[{,:]`));
    }
  });
});

describe('v21 §8.6 — the widget editor fields and buttons match the registry sizes', () => {
  it('inputs are 16px (no iOS zoom), 36px on a fine pointer and 44px on a coarse one', () => {
    const body = ruleBody('.tile-edit-input {');
    expect(computed(body, 'font-size')).toBe('16px');
    expect(computed(body, 'min-height')).toBe('36px');
    expect(coarseMinHeight('tile-edit-input')).toBe('44px');
  });

  it('buttons are 36px on a fine pointer and 44px on a coarse one', () => {
    expect(computed(ruleBody('.tile-edit-btn {'), 'min-height')).toBe('36px');
    expect(computed(ruleBody('.tile-edit-btn-text {'), 'min-height')).toBe('36px');
    expect(coarseMinHeight('tile-edit-btn')).toBe('44px');
    expect(coarseMinHeight('tile-edit-btn-text')).toBe('44px');
  });

  it('the icon preview is 64×64 (exceeds the ≥48 floor)', () => {
    const body = ruleBody('.tile-icon-preview {');
    expect(computed(body, 'width')).toBe('64px');
    expect(computed(body, 'height')).toBe('64px');
  });
});

describe('v21 §8.6 decisions, now design system tokens', () => {
  it('a field boundary is --input (3:1 on every surface, DS §2.1.2), never a literal grey', () => {
    expect(ruleBody('.tile-edit-input {')).toMatch(/border:\s*1px solid var\(--input\)/);
    expect(css).not.toMatch(/\.dark \.tile-edit-input \{/);
  });

  it('the icon tabs: selected recolours the whole tab, no border, no weight change (spec §3.1)', () => {
    const tab = ruleBody('.tile-icon-tab {');
    const active = ruleBody('.tile-icon-tab.is-active {');
    expect(tab).toMatch(/border:\s*0;/);
    expect(tab).toMatch(/font-weight:\s*600;/);
    expect(active).toMatch(/background:\s*var\(--primary\);/);
    expect(active).toMatch(/color:\s*var\(--primary-foreground\);/);
    expect(active).not.toMatch(/font-weight|border|padding/);
  });

  it('no colour literal is left in the tile-edit and tile-icon rules (DS AC-R7)', () => {
    for (const m of strip(css).matchAll(/\n {2}((?:\.dark )?\.tile-(?:edit|icon)[^{]*)\{([^}]*)\}/g)) {
      expect(m[2], m[1]).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    }
  });
});
