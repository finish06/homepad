import { test, expect } from './fixtures';
import { mockApi, makeStatusTiles } from './mockApi';

// SPEC-ui-cleanup-18.3.0 AC-001 (#262) and AC-002 (#263) — the SHARED status
// dot (⌘K launcher rows, alert history), separate from the App Grid pip that
// SPEC-242 already fixed. Read off the real cascade, in light and dark, on the
// launcher row the user actually sees.
//
// SPEC-design-system-v2-migration R10 moved the dot onto v2 tokens
// (statusDotClass in src/alerts/alerts.tsx): the --success / --danger /
// --warning fills and --muted-foreground, with no definition ring and no glow.
// What the two ACs protect is kept, measured on the new dot:
// AC-001: every filled state clears 3:1 against the row's ground, --popover
//         (WCAG 1.4.11), by its fill alone now.
// AC-002: nothing glows (so nothing but DOWN can read as an alarm), only DOWN
//         is --danger, and NOT_MONITORED is hollow: a dashed rim, no fill.
// And the shapes match the tile's pip: DOWN a diamond, DEGRADED a square.

const STATES = ['UP', 'DOWN', 'DEGRADED', 'UNKNOWN', 'NOT_MONITORED'];

// WCAG relative luminance / contrast, for the composited ring on white.
const lum = ([r, g, b]: number[]) => {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

for (const scheme of ['light', 'dark'] as const) {
  test(`the shared status dot: v2 fills clear 3:1 on --popover, no glow, shapes by state (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const { services, categories } = makeStatusTiles(STATES);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');
    await page.getByTestId('launcher-trigger').click();
    await expect(page.getByTestId('launcher-result-status')).toHaveCount(STATES.length);

    // Computed colours come back as oklch(); a 1px canvas turns them into sRGB.
    const dot = (state: string) =>
      page.locator(`[data-testid="launcher-result-status"][data-status="${state}"]`).evaluate((el) => {
        const rgb = (c: string) => {
          const cv = document.createElement('canvas');
          cv.width = cv.height = 1;
          const g = cv.getContext('2d')!;
          g.fillStyle = c;
          g.fillRect(0, 0, 1, 1);
          return Array.from(g.getImageData(0, 0, 1, 1).data.slice(0, 3));
        };
        const cs = getComputedStyle(el);
        const panel = getComputedStyle(el.closest('[data-testid="launcher-modal"]')!);
        return {
          fill: rgb(cs.backgroundColor),
          fillAlpha: cs.backgroundColor === 'rgba(0, 0, 0, 0)' || /\/ 0\)$/.test(cs.backgroundColor) ? 0 : 1,
          ground: rgb(panel.backgroundColor),
          shadow: cs.boxShadow,
          rotate: cs.rotate,
          radius: cs.borderTopLeftRadius,
          borderStyle: cs.borderTopStyle,
          width: (el as HTMLElement).offsetWidth, // the layout box, before the DOWN turn
          height: (el as HTMLElement).offsetHeight,
        };
      });

    const boxes = new Set<string>();
    for (const state of STATES) {
      const d = await dot(state);
      expect(d.shadow, `${state} has no glow`).toBe('none');
      boxes.add(`${d.width}x${d.height}`);
      if (state === 'NOT_MONITORED') {
        expect(d.fillAlpha, 'NOT_MONITORED has no fill').toBe(0);
        expect(d.borderStyle).toBe('dashed');
        continue;
      }
      expect(contrast(d.fill, d.ground), `${state} fill on --popover`).toBeGreaterThanOrEqual(3);
      expect(d.rotate, `${state} turn`).toBe(state === 'DOWN' ? '45deg' : 'none');
      if (state === 'UP' || state === 'UNKNOWN') expect(parseFloat(d.radius), `${state} is round`).toBeGreaterThanOrEqual(d.width / 2);
      else expect(parseFloat(d.radius), `${state} corner`).toBeLessThanOrEqual(2);
    }
    // One box for every state: a status change moves nothing in the row.
    expect([...boxes]).toHaveLength(1);
    // Only DOWN reads as danger: its fill differs from every other state's.
    const down = (await dot('DOWN')).fill.join();
    for (const state of ['UP', 'DEGRADED', 'UNKNOWN']) expect((await dot(state)).fill.join()).not.toBe(down);
  });
}
