import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss, { type Root } from 'postcss';
import { describe, expect, it } from 'vitest';

// #843 / #854 — from 640px the clock and weather slots reserve the clock's
// height before its lazy chunk draws (index.css), or the row grows on load
// and moves the health card and the grid. That height was worked out by hand
// from glance.css. This works it out again from the CSS itself, so changing a
// font size, the gap, the padding or the border fails here until the reserve
// moves with it. header-no-shift-843.spec.ts checks the same thing in a real
// browser at three widths.
//
// The clock is a column: the time, a gap, the date, each line at the inherited
// line-height, inside the slot's padding and border.

const read = (p: string) => postcss.parse(readFileSync(resolve(process.cwd(), p), 'utf8'));
const index = read('src/index.css');
const glance = read('src/app/glance.css');
const preflight = read('node_modules/tailwindcss/src/css/preflight.css');

// The value of `prop` in the last rule for `selector` outside any @media, or,
// with `media`, inside an @media whose params match it.
function decl(root: Root, selector: string, prop: string, media?: RegExp): string | undefined {
  let found: string | undefined;
  root.walkRules((rule) => {
    if (!rule.selectors.includes(selector)) return;
    let at: postcss.AtRule | null = null;
    for (let p: postcss.Node | undefined = rule.parent; p && p.type !== 'root'; p = p.parent) {
      if (p.type === 'atrule' && (p as postcss.AtRule).name === 'media') at = p as postcss.AtRule;
    }
    if (media ? !at || !media.test(at.params) : at) return;
    rule.walkDecls(prop, (d) => {
      found = d.value;
    });
  });
  return found;
}

const px = (v: string | undefined, what: string): number => {
  const m = v?.match(/^(-?[\d.]+)px$/);
  if (!m) throw new Error(`${what}: expected one px value, got ${v}`);
  return Number(m[1]);
};

// "16px 32px" → [16, 32]: the vertical padding is the first value, twice.
const verticalPadding = (v: string | undefined) => 2 * px(v?.split(/\s+/)[0], 'padding');

describe('the clock slot reserves the clock height from 640px (#843, #854)', () => {
  it('reads every input from the CSS', () => {
    expect(decl(glance, '.glance-time', 'font-size')).toBe('22px');
    expect(decl(glance, '.glance-date', 'font-size')).toBe('13px');
  });

  it('inherits the line-height from the html element (Tailwind preflight)', () => {
    expect(decl(preflight, 'html', 'line-height')?.replace(/\s*\/\*.*\*\//, '')).toBe('1.5');
    for (const sel of ['.glance-clock', '.glance-time', '.glance-date', '.widget', '.widget--clock']) {
      expect(decl(glance, sel, 'line-height'), sel).toBeUndefined();
      expect(decl(index, sel, 'line-height'), sel).toBeUndefined();
    }
  });

  it('matches the time, the gap, the date, the padding and the border', () => {
    const lineHeight = 1.5;
    const time = px(decl(glance, '.glance-time', 'font-size'), '.glance-time font-size') * lineHeight;
    const gap = px(decl(glance, '.glance-clock', 'gap'), '.glance-clock gap');
    const date = px(decl(glance, '.glance-date', 'font-size'), '.glance-date font-size') * lineHeight;
    const padding = verticalPadding(decl(index, '.widget--clock', 'padding'));
    const border = 2 * px(decl(index, '.widget', 'border')?.split(/\s+/)[0], '.widget border');
    const reserve = px(decl(index, '.widget--clock', 'min-height', /min-width:\s*640px/), '.widget--clock min-height at 640px');
    expect(reserve).toBe(time + gap + date + padding + border);
  });

  // The sum above uses the base padding; a narrower width may change the
  // sides, never the top and bottom.
  it('pads the clock slot 16px top and bottom at every width', () => {
    const vertical: string[] = [];
    for (const root of [index, glance])
      root.walkRules((rule) => {
        if (rule.selectors.includes('.widget--clock')) rule.walkDecls('padding', (d) => void vertical.push(d.value.split(/\s+/)[0]));
      });
    expect(vertical.length).toBeGreaterThan(0);
    expect(new Set(vertical)).toEqual(new Set(['16px']));
  });

  it('sets no line-height class on the clock markup', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/app/GlanceStrip.tsx'), 'utf8');
    expect(src).not.toMatch(/\bleading-/);
  });

  it('keeps the weather slot the same height as the clock slot', () => {
    expect(decl(index, '.widget--weather', 'min-height', /min-width:\s*640px/)).toBe(
      decl(index, '.widget--clock', 'min-height', /min-width:\s*640px/),
    );
  });
});
