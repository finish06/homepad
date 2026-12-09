import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { enterArrange, makeStatusTiles, mockApi } from './mockApi';

// SPEC-design-system-v2-migration R5 (§3.1, Caleb's rule of 2026-12-03) — the
// grid's controls, measured in a real browser:
//   AC-D01  one shape per control: no badge inside a tile link or any button,
//           and the group's status badge is outside the collapse button;
//   AC-D02  favouriting recolours the ★ itself;
//   AC-D03  no movement: a tile that goes Online → Down, and a ★ that is
//           pressed, keep their exact boxes, and nothing around them moves.

// Boxes relative to the grid's own origin: an outage also adds the Health
// panel's attention row ABOVE the grid, which moves the whole grid down by
// design; what must not move is anything inside it.
const rect = (page: Page, sel: string) =>
  page.locator(sel).evaluateAll((els) => {
    const g = document.querySelector('[data-testid="app-grid"]')!.getBoundingClientRect();
    return els.map((el) => {
      const r = el.getBoundingClientRect();
      return [r.x - g.x, r.y - g.y, r.width, r.height].map((n) => Math.round(n * 100) / 100);
    });
  });

for (const density of ['large', 'compact', 'list'] as const) {
  test(`AC-D03: a tile that goes Online → Down keeps its box, and no tile moves (${density})`, async ({ page }) => {
    const { services, categories } = makeStatusTiles(['UP', 'UP', 'UP']);
    await page.clock.install();
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member', density);
    await page.goto('/');
    const first = page.getByTestId('tool-link').first();
    await expect(first).toHaveAttribute('data-tier', 'ok');
    const before = await rect(page, '.app-grid-tool-wrap, [data-testid="tool-link"]');

    // The next poll (POLL_MS, 60 s) brings the outage.
    services[0].status = 'DOWN';
    await page.clock.runFor(61_000);
    await expect(first).toHaveAttribute('data-tier', 'down');
    if (density !== 'large') await expect(page.getByTestId('tile-statusline').first()).toContainText('✕︎ Down');
    expect(await rect(page, '.app-grid-tool-wrap, [data-testid="tool-link"]')).toEqual(before);
  });
}

test('AC-D02 / AC-D03: pressing the ★ recolours it in place; its box and the tile stay put', async ({ page }) => {
  const { services, categories } = makeStatusTiles(['UP', 'DOWN']);
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, services, categories, 'member');
  await page.goto('/');
  await enterArrange(page);
  const star = page.getByTestId('tile-favorite').first();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.move(0, 0);
  // The star's box relative to its own tile's top-right corner: favouriting
  // also adds the Favorites group, which re-packs the board by design, and
  // since SPEC-box-layout-fill a tile's width follows its box's (D-18).
  const look = () =>
    star.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const t = el.closest('.app-grid-tool-wrap')!.getBoundingClientRect();
      return { box: [t.right - r.right, r.y - t.y, r.width, r.height, t.height], color: getComputedStyle(el).color };
    });
  const before = await look();

  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  const warning = await page.evaluate(() => {
    const el = document.createElement('i');
    el.style.color = 'var(--warning-text)';
    document.body.append(el);
    const v = getComputedStyle(el).color;
    el.remove();
    return v;
  });
  // The control's own colour changes (no second shape lights up inside it)…
  await expect.poll(async () => (await look()).color).toBe(warning);
  expect(before.color).not.toBe(warning);
  // …in the same box, on a tile of the same size.
  expect((await look()).box).toEqual(before.box);
});

for (const density of ['large', 'compact', 'list'] as const) {
  test(`AC-D01: no badge inside a tile link or any button; the group badge sits outside the chevron (${density})`, async ({ page }) => {
    const { services, categories } = makeStatusTiles(['UP', 'DEGRADED', 'DOWN', 'NOT_MONITORED']);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member', density);
    await page.goto('/');
    await expect(page.getByTestId('box-status-badge')).toBeVisible();
    const nested = await page.evaluate(
      () => document.querySelectorAll('a [data-slot="badge"], button [data-slot="badge"], [role="tab"] [data-slot="badge"], [role="radio"] [data-slot="badge"], [role="menuitemradio"] [data-slot="badge"]').length,
    );
    expect(nested).toBe(0);
    const badge = page.getByTestId('box-status-badge');
    await expect(badge).toHaveAttribute('data-variant', 'down');
    await expect(badge).toHaveText('✕︎1 down');
    // The badge and the chevron are siblings in the heading row, not nested.
    const chevron = await page.getByTestId('box-chevron').boundingBox();
    const b = await badge.boundingBox();
    expect(chevron!.x + chevron!.width <= b!.x || b!.x + b!.width <= chevron!.x).toBe(true);
  });
}

// R5b (U-3) — phones get two tiles per row in Large and Compact; List stays a
// list. No sideways scroll.
for (const density of ['large', 'compact', 'list'] as const) {
  test(`U-3: at 390px ${density} draws ${density === 'list' ? 'one tile' : 'two tiles'} per row`, async ({ page }) => {
    const { services, categories } = makeStatusTiles(['UP', 'UP', 'DOWN', 'NOT_MONITORED']);
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, services, categories, 'member', density);
    await page.goto('/');
    await expect(page.getByTestId('tool-link')).toHaveCount(4);
    const ys = await page.getByTestId('tool-link').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().y)));
    expect(ys.filter((y) => y === ys[0]).length).toBe(density === 'list' ? 1 : 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

// R5b — the check strip is the history meter: its cells keep their labels
// and the hover tooltip with the check's time (cap4), in a real browser. The
// gate's device has touch (no hover, so no tooltip by design, AC-004); this
// one test runs as a mouse-only desktop.
test.describe('mouse-only desktop', () => {
  test.use({ hasTouch: false });
  test('the history strip keeps the per-check tooltip with its time', async ({ page }) => {
    const { services, categories } = makeStatusTiles(['UP']);
    const at = (m: number) => new Date(Date.UTC(2026, 10, 28, 9, m)).toISOString();
    Object.assign(services[0], { uptimeChecks: [0, 1, 2, 3].map((m) => ({ success: m !== 2, timestamp: at(m) })) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member', 'large');
    await page.goto('/');
    const cells = page.getByTestId('uptime-dot');
    await expect(cells).toHaveCount(4);
    await expect(page.locator('[data-slot="status-meter"][data-variant="history"]')).toHaveAttribute('role', 'group');
    await cells.nth(2).hover();
    const tip = page.getByTestId('uptime-tooltip');
    // SPEC-tile-status-history — the panel's mark (✕︎), not cap4's ✗.
    await expect(tip).toContainText('✕\uFE0E Failed');
    await expect(page.getByTestId('uptime-tooltip-time')).toHaveText(/^[A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2}$/);
    await page.mouse.move(0, 0);
    await expect(tip).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'App UP' })).toHaveAccessibleDescription('Last 4 checks: 3 up, 1 down');
  });
});
