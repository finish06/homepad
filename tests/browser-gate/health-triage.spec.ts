import type { Page } from '@playwright/test';
import { resolve } from 'node:path';
import { test, expect } from './fixtures';
import { INFO_OFF, downFor, mockWidgets, slowAt, type ServiceRow } from './widgetMocks';

// SPEC-health-triage — the attention row, locate and "Show only these" in a
// real browser, where jsdom can't see layout, scrolling, focus order or
// colour: TC-009 (locate lands below the sticky header; no animation under
// reduced motion), TC-011 (no filtered skeleton shape), TC-019 (the row's
// height and no wrap), TC-022 (the guard), TC-023 (contrast) and TC-024 (tab
// order).

const LONG = 'A service name that runs to forty chars.';

// Down in this order: Sonarr 6 min, Radarr 14 min, Grafana slow; more on demand.
function fleet(n: 1 | 3 | 6, long = false) {
  return (list: ServiceRow[]) =>
    list.map((s, i) => {
      const name = long ? `${LONG.slice(0, 39 - String(i).length)}${i}` : s.name;
      if (i >= n) return { ...s, name };
      const status = i % 3 === 2 ? slowAt(1200 + i * 100) : downFor(6 + i * 4);
      return { ...s, name, ...status };
    });
}

async function open(page: Page, width: number, opts: Parameters<typeof mockWidgets>[1] = {}) {
  await page.setViewportSize({ width, height: 900 });
  const mock = await mockWidgets(page, { density: 'compact', info: INFO_OFF, ...opts });
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  return mock;
}

const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

test.describe('locate (TC-009)', () => {
  for (const width of [1440, 390]) {
    test(`${width}: a chip press brings the tile into view, below the sticky header, focused and marked`, async ({ page }) => {
      // A short viewport, so the tile starts off screen.
      await open(page, width, { role: 'member', services: fleet(1) });
      await page.setViewportSize({ width, height: 420 });
      await page.getByTestId('health-attention-chip').first().click();
      const wrap = page.locator('[data-testid="app-grid"] .app-grid-tool-wrap[data-service-id="jellyfin"]');
      await expect(wrap).toHaveClass(/is-located/);
      await expect(wrap.getByTestId('tool-link')).toBeFocused();
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const t = document
              .querySelector('[data-testid="app-grid"] .app-grid-tool-wrap[data-service-id="jellyfin"]')!
              .getBoundingClientRect();
            const h = document.querySelector('header')!.getBoundingClientRect();
            return t.top >= h.bottom - 1 && t.bottom <= window.innerHeight + 1;
          }),
        )
        .toBe(true);
      await expect(wrap).not.toHaveClass(/is-located/, { timeout: 4000 });
    });
  }

  test('reduced motion: the mark has no animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 1440, { role: 'member', services: fleet(1) });
    await page.getByTestId('health-attention-chip').first().click();
    const anim = await page.evaluate(() => {
      const a = document.querySelector('.app-grid-tool-wrap.is-located > .app-grid-tool') as HTMLElement;
      const cs = getComputedStyle(a);
      return { name: cs.animationName, outline: cs.outlineStyle };
    });
    expect(anim.name).toBe('none');
    expect(anim.outline).toBe('solid');
  });
});

test('filter on, then reload: the skeleton cache still holds the full grid (TC-011)', async ({ page }) => {
  await open(page, 1440, { role: 'member', services: fleet(1) });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('homepad.gridShape')), { timeout: 3000 })
    .not.toBeNull();
  const full = await page.evaluate(() => localStorage.getItem('homepad.gridShape'));
  await page.getByTestId('health-attention-only').click();
  await expect(page.getByTestId('attention-filter-banner')).toBeVisible();
  await expect(page.locator('[data-testid="app-grid"] [data-testid="app-grid-box"]')).toHaveCount(1);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => localStorage.getItem('homepad.gridShape'))).toBe(full);
  await page.reload();
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  await expect(page.getByTestId('attention-filter-banner')).toHaveCount(0);
  await expect(page.locator('[data-testid="app-grid"] [data-testid="app-grid-box"]')).toHaveCount(2);
  const shape = JSON.parse((await page.evaluate(() => localStorage.getItem('homepad.gridShape')))!);
  expect(shape.boxes).toHaveLength(2);
});

test.describe('the row is one line, two at 720px and below (TC-019)', () => {
  for (const width of [390, 800, 1024, 1280, 1440, 1920])
    for (const n of [1, 3, 6] as const)
      test(`${width}px, ${n} in attention, 40-character names`, async ({ page }) => {
        await open(page, width, { role: 'member', services: fleet(n, true) });
        const row = page.getByTestId('health-attention');
        await expect(row).toBeVisible();
        const m = await page.evaluate(() => {
          const r = document.querySelector('[data-testid="health-attention"]')!.getBoundingClientRect();
          const chips = Array.from(document.querySelectorAll('.health-attention-chip')).map((c) => c.getBoundingClientRect());
          const sw = document.querySelector('[data-testid="health-attention-only"]')!.getBoundingClientRect();
          return {
            h: r.height,
            chipTops: chips.map((c) => Math.round(c.top)),
            chipHeights: chips.map((c) => Math.round(c.height)),
            chipRight: Math.max(...chips.map((c) => c.right)),
            rowRight: r.right,
            swTop: sw.top,
            chipTop: chips[0].top,
          };
        });
        const narrow = width <= 720;
        expect(Math.round(m.h)).toBe(narrow ? 96 : 44);
        // No chip wraps: every chip on one line, each one 44px tall.
        expect(new Set(m.chipTops).size).toBe(1);
        for (const h of m.chipHeights) expect(h).toBe(44);
        expect(m.chipRight).toBeLessThanOrEqual(m.rowRight + 1);
        if (narrow) expect(m.swTop).toBeGreaterThan(m.chipTop + 40);
        else expect(Math.abs(m.swTop - m.chipTop)).toBeLessThanOrEqual(1);
        expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
      });
});

test.describe('the guard (AC-025, TC-022)', () => {
  test('STALE: the verdict, Retry and no row; a filter that was on turns off and every tile comes back', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockWidgets(page, { role: 'admin', density: 'compact', info: INFO_OFF, services: fleet(1) });
    await page.goto('/');
    await expect(page.getByTestId('health-attention')).toBeVisible();
    await page.getByTestId('health-attention-only').click();
    await expect(page.locator('[data-testid="app-grid"] .app-grid-tool-wrap')).toHaveCount(1);
    // From here every poll fails, so the data only gets older.
    await page.route('**/api/services', (route) => route.fulfill({ status: 500, body: '' }));
    await page.clock.fastForward('16:00');
    await page.clock.runFor(2000);
    await expect(page.getByTestId('health-headline')).toHaveText(/Status is 1[67] minutes old/);
    await expect(page.getByTestId('health-retry')).toBeVisible();
    await expect(page.getByTestId('health-attention')).toHaveCount(0);
    await expect(page.getByTestId('attention-filter-banner')).toHaveCount(0);
    await expect(page.locator('[data-testid="app-grid"] .app-grid-tool-wrap')).toHaveCount(6);
    await expect(page.getByTestId('attention-filter-announce')).toHaveText('Status is out of date. Showing all apps.');
  });

  test('not monitored: the verdict and "Connect a status source"; no row', async ({ page }) => {
    await open(page, 1440, {
      role: 'admin',
      services: (list) => list.map((s) => ({ ...s, status: 'NOT_MONITORED', responseTimeMs: undefined })),
    });
    await expect(page.getByTestId('health-headline')).toHaveText('Status is not being checked');
    await expect(page.getByTestId('health-connect-cta')).toBeVisible();
    await expect(page.getByTestId('health-dismiss')).toBeVisible();
    await expect(page.getByTestId('health-attention')).toHaveCount(0);
  });
});

test.describe('contrast (AC-028, TC-023)', () => {
  for (const scheme of ['light', 'dark'] as const)
    test(`${scheme}: the row and the bar pass axe colour-contrast`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, 1440, { role: 'member', services: fleet(3) });
      if (scheme === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark'));
      await page.getByTestId('health-attention-only').click();
      await page.addScriptTag({ path: resolve(process.cwd(), 'node_modules/axe-core/axe.min.js') });
      const res = await page.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
        return axe.run(
          { include: [['[data-testid="health-attention"]'], ['[data-testid="attention-filter-banner"]']] },
          { runOnly: ['color-contrast', 'target-size'] },
        );
      });
      expect(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
      // 44px targets (AC-028).
      const sizes = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.health-attention-chip, [data-testid="health-attention-only"], .attention-filter-banner-all')).map((b) => {
          const r = b.getBoundingClientRect();
          return Math.min(r.width, r.height);
        }),
      );
      for (const s of sizes) expect(s).toBeGreaterThanOrEqual(44);
    });
});

test.describe('tab order matches screen order (AC-029, TC-024)', () => {
  for (const width of [1440, 390])
    test(`${width}px`, async ({ page }) => {
      await open(page, width, { role: 'member', services: fleet(6) });
      await page.getByTestId('status-bar-down').focus();
      const seen: { id: string; x: number; y: number }[] = [];
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab');
        const f = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          const r = el.getBoundingClientRect();
          return { id: el.dataset.testid ?? el.tagName, x: r.left, y: r.top };
        });
        seen.push(f);
        if (f.id === 'health-attention-only') break;
      }
      const ids = seen.map((s) => s.id);
      const chips = width > 720 ? 3 : 2;
      expect(ids).toEqual([...Array(chips).fill('health-attention-chip'), 'health-attention-more', 'health-attention-only']);
      // Reading order: left to right on a line, then down.
      for (let i = 1; i < seen.length; i++) {
        const a = seen[i - 1];
        const b = seen[i];
        expect(b.y > a.y + 1 || (Math.abs(b.y - a.y) <= 1 && b.x > a.x)).toBe(true);
      }
    });
});
