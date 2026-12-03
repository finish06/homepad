// Kare's v12.4.0 (9aaad1e) design-system alignment findings — the last-mile
// light-mode contrast misses (#188/#189/#191) and sub-44 touch targets
// (#189/#190) that keep the reference app from passing its own system, plus the
// #185 advisory on the "+ Add apps" button. Source: design-review-20260629.md.
//
// jsdom has NO layout/paint/contrast engine (same constraint as
// dashboard-a11y.test.ts), so we guard the class hooks / CSS rules that ENFORCE
// each rule; Kare re-measures the real pixels in the browser before merge. Each
// test is named for the observed symptom and tagged with its issue id.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const appHeader = read('src/app/AppHeader.tsx');
const statusBar = read('src/app/StatusBar.tsx');
const css = read('src/index.css');

// Grab the className string of the element carrying a given data-testid (mirrors
// dashboard-a11y.test.ts so attribute reordering can't break the assertion).
function classesFor(src: string, testid: string): string {
  const i = src.indexOf(`data-testid="${testid}"`);
  expect(i, `data-testid="${testid}" not found`).toBeGreaterThan(-1);
  const window = src.slice(i, i + 1600);
  const m = window.match(/className=\{?`([^`]*)`/) ?? window.match(/className="([^"]*)"/);
  expect(m, `className for ${testid} not found`).not.toBeNull();
  return m![1];
}

// (#188 and the #185 "+ Add apps" advisory guarded the retired Catalog's "..."
// menu trigger / open-library button; removed with Catalog.tsx.)

describe('#189 — quick-launcher placeholder contrast + bar height', () => {
  // Measured: placeholder rgb(154,163,184) #9aa3b8 = 2.53:1; bar 36px tall.
  // SPEC-design-system-v2-migration R2: #6e6e6e measured 4.47:1 on the v2
  // --muted pill; the placeholder reads the one muted text token (5.2:1 / 7.7:1,
  // DS pair), and the browser gate measures it (a11y-touch-v19 AC-007).
  it('A189 — launcher placeholder drops the failing #9aa3b8 for the muted text token', () => {
    const rule = css.match(/\.launcher-trigger-placeholder\s*\{([^}]*)\}/);
    expect(rule, '.launcher-trigger-placeholder rule not found').not.toBeNull();
    expect(rule![1]).not.toMatch(/#9aa3b8/);
    expect(rule![1]).toMatch(/color:\s*var\(--v-muted\)/);
  });

  it('A189 — launcher trigger bar is >=44px tall', () => {
    const rule = css.match(/\.launcher-trigger\s*\{([^}]*)\}/);
    expect(rule, '.launcher-trigger rule not found').not.toBeNull();
    expect(rule![1]).toMatch(/min-height:\s*44px/);
  });
});

describe('#190 — settings gear touch target', () => {
  // Measured: 36x36 (h-9 w-9); the bell beside it is 44. Match the bell + "...".
  it('A190 — settings gear is >=44px (h-11 w-11, no h-9 w-9)', () => {
    const cls = classesFor(appHeader, 'settings-gear');
    expect(cls).toContain('h-11');
    expect(cls).toContain('w-11');
    expect(cls).not.toContain('h-9');
    expect(cls).not.toContain('w-9');
  });
});

describe('#191 — header status captions contrast (light)', () => {
  // Measured: "Updated just now" neutral-400 @12px on white = 2.52:1.
  it('A191 — "Updated X ago" caption drops the failing neutral-400 light color', () => {
    const cls = classesFor(appHeader, 'status-last-updated');
    expect(cls).not.toMatch(/(?<!dark:)text-neutral-400/);
    expect(cls).toContain('text-neutral-500'); // light now 4.74:1
    // dark unified onto neutral-400 (matches the "N not monitored" caption,
    // ~7.7:1) — neutral-500 measured a borderline ~4.1:1 on the dark header.
    expect(cls).toContain('dark:text-neutral-400');
  });

  it('A191 — the not-monitored count is a token-driven health chip (AA), not a resting neutral caption', () => {
    // v15: the count strip → health panel (§4.2). The "not monitored" count is no
    // longer a Tailwind neutral caption — it renders as a .health-chip whose
    // number/label read --v-muted (light ≈4.9:1, AA) via CSS, so the contrast
    // that #191 guarded now lives in the token layer (dashboard-a11y guards it).
    expect(statusBar).toMatch(/health-chip-label/);
    expect(statusBar).toMatch(/not monitored/);
  });
});
