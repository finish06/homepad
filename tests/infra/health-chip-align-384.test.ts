// #384 (v15 health summary) — Kare's live-measured chip fixes, carried forward
// by SPEC-design-system-v2-migration R4. Kare's v2 mock replaces the boxed
// count chips with large counts beside the verdict (U-7, "26 up"), and Caleb's
// control rule (spec §3.1) makes each one control one shape. What #384 asked
// for survives in that form: the counts line up as a group, the UP number is
// text-grade green, and the control has a visible state, now on the whole
// button. jsdom has no layout engine, so this reads the stylesheet; the
// rendered boxes are checked in the browser gate (widget-area, health-triage).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
const rule = (sel: string) => {
  const m = css.match(new RegExp(sel.replace(/[.[\]()'*]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
};

describe('#384 / R4 — the counts sit as one group beside the verdict', () => {
  it('is a right-aligned flex row beside the badge, left-aligned on its own row on a phone', () => {
    // The base rule (the verdict grid also places .health-chips, by its own selector).
    const r = rule('\n  .health-chips');
    expect(r).not.toBeNull();
    expect(r!).toMatch(/display:\s*flex/);
    expect(r!).toMatch(/justify-content:\s*flex-end/);
    expect(css).toMatch(/max-width:\s*480px\)\s*\{\s*\.health-chips\s*\{\s*justify-content:\s*flex-start/);
  });
});

describe('#384 / R4 — one shape per control (spec §3.1)', () => {
  it('draws no box at rest: no fill, no border', () => {
    const r = rule('\n  .health-chip');
    expect(r).not.toBeNull();
    expect(r!).toMatch(/background:\s*transparent/);
    expect(r!).toMatch(/border:\s*0/);
  });

  it('hover and the open state recolour the whole button, with the design system hover fill', () => {
    expect(css).toMatch(/\.health-chip:hover,\s*\.health-chip\[aria-expanded='true'\]\s*\{\s*background:\s*var\(--accent\);/);
  });

  it('colors the UP number with the text-grade token, not the fill-grade one, in both modes', () => {
    const r = rule(".health-chip[data-sev='up'] .health-chip-n");
    expect(r).not.toBeNull();
    expect(r!).toMatch(/color:\s*var\(--success-text\)/); // R11: was the --v-up-strong alias
  });
});

// R4 (#872 review): on a phone the counts sit right under the service line,
// before the stale / not-monitored actions.
describe('phone order of the verdict rows', () => {
  it('puts the notice actions after the counts at 480px and below', () => {
    const raw = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    const block = raw.match(/@media \(max-width: 480px\) \{\s*\.health-verdict > \.health-chips \{[\s\S]*?\n {2}\}/)?.[0] ?? '';
    expect(block).toMatch(/\.health-verdict > \.health-chips \{[^}]*order: 1;/);
    expect(block).toMatch(/\.health-verdict > \.health-notice-actions \{[^}]*order: 2;/);
  });
});
