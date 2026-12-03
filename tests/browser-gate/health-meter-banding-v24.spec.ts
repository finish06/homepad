import { test, expect } from './fixtures';
import { mockApi, makeStatusTiles } from './mockApi';

// SPEC-v24 health-meter banding, carried forward by SPEC-design-system-v2-
// migration R4: the meter is now the design system's summary status meter (DS
// spec §2.7.2, AC-SM02–SM05). v24 painted one tick per service in three bands,
// healthy-first; the summary paints one part per state, worst first (Down, Slow,
// Online, No status), each as wide as its count, never under 8px, and
// "no status" has no fill and a dashed rim so it can't read as online.
// DEGRADED is "Slow", its own amber part (v24 folded it into red). A paint read,
// so it runs in a real Chromium: jsdom has no layout.

// Layout order deliberately interleaves every state, so a pass proves ordering.
const STATES = ['UP', 'DOWN', 'NOT_MONITORED', 'UP', 'DEGRADED', 'UNKNOWN', 'DOWN', 'UP'];

test.describe('health meter: the summary status meter (DS AC-SM02–SM05)', () => {
  test('paints Down, Slow, Online, No status left to right, widths in proportion, unknown dashed', async ({ page }) => {
    const { services, categories } = makeStatusTiles(STATES);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');

    const meter = page.getByTestId('health-meter');
    await expect(meter).toBeVisible();
    // #872 review: the chips say the counts, so the bar is a picture hidden
    // from screen readers; the legend below says them in words.
    await expect(meter.locator('[data-slot="status-meter-bar"]')).toHaveAttribute('aria-hidden', 'true');

    const parts = await meter.locator('[data-slot="status-meter-part"]').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          state: el.getAttribute('data-state'),
          count: Number(el.getAttribute('data-count')),
          x: r.x,
          w: r.width,
          h: r.height,
          bg: cs.backgroundColor,
          border: cs.borderTopStyle,
        };
      }),
    );
    // Worst first, by painted position.
    expect([...parts].sort((a, b) => a.x - b.x).map((p) => p.state)).toEqual(['down', 'slow', 'ok', 'unknown']);

    // AC-SM04 — 8px tall.
    for (const p of parts) expect(Math.abs(p.h - 8), p.state!).toBeLessThanOrEqual(0.5);

    // AC-SM02/SM03 — each part ∝ its count within 1px, after the 8px floor
    // (none of these is under the floor at 1440).
    const perUnit = parts.reduce((s, p) => s + p.w, 0) / parts.reduce((s, p) => s + p.count, 0);
    for (const p of parts) {
      expect(p.w, `${p.state} ≥ 8px`).toBeGreaterThanOrEqual(8);
      expect(Math.abs(p.w - p.count * perUnit), `${p.state} ∝ ${p.count}`).toBeLessThanOrEqual(1);
    }

    // AC-SM05 — three distinct status fills; unknown is unfilled with a dashed rim.
    const fill = (s: string) => parts.find((p) => p.state === s)!;
    expect(new Set([fill('down').bg, fill('slow').bg, fill('ok').bg]).size).toBe(3);
    expect(fill('unknown').bg).toBe('rgba(0, 0, 0, 0)');
    expect(fill('unknown').border).toBe('dashed');

    // AC-SM06 — a four-item legend with symbol, word and count.
    await expect(meter.locator('[data-slot="status-meter-legend-item"]')).toHaveText([
      '\u2715\uFE0EDown2',
      '\u25B2\uFE0ESlow1',
      '\u2713\uFE0EOnline3',
      '?\uFE0ENo status2',
    ]);
  });

  test('one down among many still shows: the 8px floor (AC-SM03)', async ({ page }) => {
    const { services, categories } = makeStatusTiles(['DOWN', ...Array.from({ length: 69 }, () => 'UP')]);
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');
    const down = page.getByTestId('health-meter').locator('[data-slot="status-meter-part"][data-state="down"]');
    await expect(down).toBeVisible();
    const w = await down.evaluate((el) => el.getBoundingClientRect().width);
    expect(w).toBeGreaterThanOrEqual(8);
  });
});
