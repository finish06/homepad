import { test, expect } from './fixtures';
import { mockApi, makeStatusTiles } from './mockApi';

// SPEC-ui-cleanup-18.3.0 AC-001 (#262) and AC-002 (#263) protected the ⌘K
// launcher row's status DOT. SPEC-command-palette-actions D-7 (#721) replaced
// that dot with the tile's status words ("✓︎ Online", "✕︎ Down", …), so what
// the two ACs protect is kept, measured on the words:
// AC-001: every state is legible on the row's ground, --popover: text
//         contrast ≥ 4.5:1 now (WCAG 1.4.3), not a fill's 3:1.
// AC-002: nothing glows, only DOWN is --danger, and NOT_MONITORED reads
//         neutral (the muted text colour), with a symbol and a word.
// And one slot width for every state: a status change moves nothing.

const STATES = ['UP', 'DOWN', 'DEGRADED', 'UNKNOWN', 'NOT_MONITORED'];
const WORDS: Record<string, string> = {
  UP: '✓︎ Online',
  DOWN: '✕︎ Down',
  DEGRADED: '▲︎ Slow',
  UNKNOWN: '?︎ Unknown',
  NOT_MONITORED: '?︎ Not monitored',
};

// WCAG relative luminance / contrast.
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
  test(`the launcher row's status words: ≥4.5:1 on --popover, no glow, one slot (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const { services, categories } = makeStatusTiles(STATES);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');
    await page.getByTestId('launcher-trigger').click();
    await expect(page.getByTestId('launcher-result-status')).toHaveCount(STATES.length);
    // Row 0 is selected: its words are read on the selected row's ground.
    const word = (state: string) =>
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
        const row = el.closest('[role="option"]')!;
        const ground = row.getAttribute('aria-selected') === 'true' ? getComputedStyle(row).backgroundColor : getComputedStyle(el.closest('[data-testid="launcher-modal"]')!).backgroundColor;
        return {
          text: el.textContent,
          colour: rgb(cs.color),
          ground: rgb(ground),
          shadow: cs.textShadow + cs.boxShadow,
          width: (el as HTMLElement).offsetWidth,
        };
      });

    const widths = new Set<number>();
    const colours = new Map<string, string>();
    for (const state of STATES) {
      const w = await word(state);
      expect(w.text, state).toBe(WORDS[state]);
      expect(w.shadow, `${state} has no glow`).toBe('nonenone');
      expect(contrast(w.colour, w.ground), `${state} on its ground`).toBeGreaterThanOrEqual(4.5);
      widths.add(w.width);
      colours.set(state, w.colour.join());
    }
    expect([...widths]).toHaveLength(1);
    // Only DOWN reads as danger: its colour differs from every other state's.
    for (const state of ['UP', 'DEGRADED', 'UNKNOWN', 'NOT_MONITORED']) expect(colours.get(state)).not.toBe(colours.get('DOWN'));
    // NOT_MONITORED and UNKNOWN are the neutral muted text.
    expect(colours.get('NOT_MONITORED')).toBe(colours.get('UNKNOWN'));
  });
}
