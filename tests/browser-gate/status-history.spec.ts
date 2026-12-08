import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { HISTORY_NOW, makeHistoryTiles } from './mockApi';
import { DENSITIES, MODES, WIDTHS, openHistoryGrid, type Box } from './statusHistoryBoxes';

// SPEC-tile-status-history (#719) — the status panel in a real browser: what
// jsdom can't see. Placement and clipping (AC-022), the phone sheet (AC-023),
// focus and Tab (AC-024, AC-025), hit areas (AC-004), and Caleb's control rule:
// every interactive piece keeps its box through every state change (AC-005,
// AC-030, AC-031). At 390, 820 and 1440, light and dark. The gate's project
// has touch on (a coarse pointer); the fine-pointer cases turn it off.

test.use({ timezoneId: 'UTC' });

const SHOTS = resolve(process.cwd(), 'test-results/screenshots/status-history');
mkdirSync(SHOTS, { recursive: true });

type Svc = ReturnType<typeof makeHistoryTiles>['services'][number] & Record<string, unknown>;

// By attribute, not by role: the phone sheet is modal, and while it is open
// the page behind it is out of the accessibility tree.
const wrapOf = (page: Page, name: string) =>
  page.locator('.app-grid-tool-wrap:not([data-favorite-copy])').filter({ has: page.locator(`[data-testid="tool-link"][aria-label="${name}"]`) });
const statusOf = (page: Page, name: string) => wrapOf(page, name).locator(`button[aria-label^="Status for ${name}:"]`);
const panel = (page: Page) => page.getByRole('dialog', { name: / status$/ });

async function box(l: Locator): Promise<Box> {
  const b = await l.boundingBox();
  expect(b, 'element has no box').not.toBeNull();
  return { x: b!.x, y: b!.y, w: b!.width, h: b!.height };
}

function sameBox(a: Box, b: Box, what: string) {
  for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(a[k] - b[k]), `${what} ${k}: ${a[k]} → ${b[k]}`).toBeLessThanOrEqual(0.5);
}

// Serve a new services list and make the app poll now (it re-polls when the
// tab becomes visible, AC-002 of v13).
async function poll(page: Page, services: unknown[]) {
  await page.route('**/api/services', (r) => r.fulfill({ json: { services } }));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}

function withSonarr(services: Svc[], over: Record<string, unknown>): Svc[] {
  return services.map((s) => (s.name === 'Sonarr' ? { ...s, ...over } : s)) as Svc[];
}

const all = () => makeHistoryTiles().services as Svc[];

test.describe('opening and the tile link', () => {
  test('a press on the status opens the panel and not the app', async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    // Tall enough for the panel to fit below Sonarr's status (spec step 1).
    await openHistoryGrid(page, { w: 1440, h: 1200, density: 'large' });
    const popups: string[] = [];
    context.on('page', (p) => popups.push(p.url()));
    const url = page.url();
    const tile = await box(wrapOf(page, 'Sonarr').getByTestId('tool-link'));
    await statusOf(page, 'Sonarr').click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page)).toHaveAccessibleName('Sonarr status');
    await expect(panel(page).getByRole('heading', { name: 'Sonarr' })).toBeFocused();
    await expect(statusOf(page, 'Sonarr')).toHaveAttribute('aria-expanded', 'true');
    expect(popups).toEqual([]);
    expect(page.url()).toBe(url);
    sameBox(tile, await box(wrapOf(page, 'Sonarr').getByTestId('tool-link')), 'Sonarr tile');
    // Below the status (it fits there at 1440).
    const s = await box(statusOf(page, 'Sonarr'));
    const p = await box(panel(page));
    expect(p.y).toBeGreaterThanOrEqual(s.y + s.h);
    await expect(panel(page).getByTestId('status-panel-word')).toHaveText('✕︎ Down');
    await expect(panel(page).getByTestId('status-panel-detail')).toHaveText('Down for 30 minutes');
    await page.screenshot({ path: `${SHOTS}/step-01-large-down-1440-light.png` });
  });

  for (const action of ['new_tab', 'same_tab', 'iframe'] as const) {
    test(`the tile link is not intercepted — ${action}`, async ({ page, context }) => {
      const services = all().map((s) => ({ ...s, clickAction: action }));
      await context.route('https://sonarr.example.test/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Sonarr</title>ok' }));
      await openHistoryGrid(page, { w: 1440, h: 900, density: 'compact', services });
      const link = wrapOf(page, 'Sonarr').getByTestId('tool-link');
      for (const part of ['.app-grid-tool-name', '.app-grid-tool-icon'] as const) {
        if (action === 'new_tab') {
          const [popup] = await Promise.all([context.waitForEvent('page'), link.locator(part).click()]);
          await popup.waitForURL(/sonarr\.example\.test/);
          await popup.close();
        } else if (action === 'same_tab') {
          await link.locator(part).click();
          await page.waitForURL(/sonarr\.example\.test/);
          await page.goBack();
          await page.getByTestId('tool-link').first().waitFor();
        } else {
          await link.locator(part).click();
          await expect(page.getByTestId('iframe-overlay-panel')).toBeVisible();
          await page.getByTestId('iframe-overlay-close').click();
        }
        await expect(panel(page)).toHaveCount(0);
      }
      // AC-013 — Open app uses the same action, then the panel closes.
      await statusOf(page, 'Sonarr').click();
      const open = panel(page).getByRole('link', { name: /Open app/ });
      if (action === 'new_tab') {
        const [popup] = await Promise.all([context.waitForEvent('page'), open.click()]);
        await popup.waitForURL(/sonarr\.example\.test/);
      } else if (action === 'same_tab') {
        await open.click();
        await page.waitForURL(/sonarr\.example\.test/);
        return;
      } else {
        await open.click();
        await expect(page.getByTestId('iframe-overlay-panel')).toBeVisible();
      }
      await expect(panel(page)).toHaveCount(0);
    });
  }
});

test.describe('same boxes before and after each state change (AC-005, AC-030, AC-031)', () => {
  for (const { w, h } of WIDTHS) {
    for (const density of DENSITIES) {
      for (const mode of MODES) {
        test(`${w} ${density} ${mode}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: mode });
          const services = withSonarr(all(), { status: 'UP', responseTimeMs: 41 });
          await openHistoryGrid(page, { w, h, density, services });
          const btn = statusOf(page, 'Sonarr');
          const tiles = page.getByTestId('tool-link');
          const tileBoxes = async () => Promise.all((await tiles.all()).map(box));
          const rest = await box(btn);
          const restTiles = await tileBoxes();
          // Control states (hover, focus, open) never change the button's box.
          // A status change changes its words, which on Large (✓ vs ✕) and in
          // a List row ("Online · 41 ms" vs "Down · 6m") have their own widths,
          // as in 18.15.1; the edges the button is placed by never move.
          const fixedEdges = (b: Box) =>
            density === 'list' ? { x: b.x + b.w, y: b.y, w: 0, h: b.h } : density === 'large' ? { x: b.x, y: b.y, w: 0, h: b.h } : b;
          const check = async (what: string, statusChanged = false) => {
            const now = await box(btn);
            if (statusChanged) sameBox(fixedEdges(rest), fixedEdges(now), `status button (${what})`);
            else sameBox(rest, now, `status button (${what})`);
            const tilesNow = await tileBoxes();
            tilesNow.forEach((b, i) => sameBox(restTiles[i], b, `tile ${i} (${what})`));
          };
          await btn.hover();
          await check('hover');
          await btn.focus();
          await check('focus');
          await btn.click();
          await expect(panel(page)).toBeVisible();
          await check('open');

          // The open panel through Online → Down → Slow: its outer box and
          // every section's box stay put.
          const sections = panel(page).locator('[data-section]');
          const before = await box(panel(page));
          const beforeSections = await Promise.all((await sections.all()).map(box));
          for (const [status, over] of [
            ['DOWN', { status: 'DOWN', responseTimeMs: undefined }],
            ['DEGRADED', { status: 'DEGRADED', responseTimeMs: 1930 }],
          ] as const) {
            await poll(page, withSonarr(all(), over));
            await expect(btn).toHaveAttribute('data-status', status);
            // Large's one-shot pulse (SPEC-242 D-4) is a transform: let it end.
            if (density === 'large') {
              await expect(btn).toHaveAttribute('data-pulsing', 'true');
              await expect(btn).toHaveAttribute('data-pulsing', 'false');
            }
            sameBox(before, await box(panel(page)), `panel (${status})`);
            const now = await Promise.all((await sections.all()).map(box));
            expect(now.length).toBe(beforeSections.length);
            now.forEach((b, i) => sameBox(beforeSections[i], b, `section ${i} (${status})`));
            await check(`status ${status}`, true);
          }
          await page.keyboard.press('Escape');
          await expect(panel(page)).toHaveCount(0);
          await check('closed', true);
        });
      }
    }
  }
});

test.describe('panel controls keep their box (AC-030)', () => {
  for (const { w, h } of WIDTHS) {
    for (const touch of [true, false]) {
      test.describe(touch ? 'coarse pointer' : 'fine pointer', () => {
        test.use({ hasTouch: touch });
        test(`${w}: Close, the list (top and bottom) and Open app`, async ({ page }) => {
          await openHistoryGrid(page, { w, h, density: 'compact' });
          await statusOf(page, 'Sonarr').click();
          await expect(panel(page)).toBeVisible();
          const parts = {
            close: panel(page).getByRole('button', { name: 'Close' }),
            list: panel(page).getByRole('region', { name: 'Last 20 checks' }),
            open: panel(page).getByRole('link', { name: /Open app/ }),
          };
          for (const [name, l] of Object.entries(parts)) {
            const b0 = await box(l);
            await l.hover();
            sameBox(b0, await box(l), `${name} hover`);
            await l.focus();
            sameBox(b0, await box(l), `${name} focus`);
            const c = await box(l);
            await page.mouse.move(c.x + c.w / 2, c.y + c.h / 2);
            await page.mouse.down();
            sameBox(b0, await box(l), `${name} pressed`);
            // Let go somewhere harmless: the panel's title.
            const t = await box(panel(page).getByRole('heading'));
            await page.mouse.move(t.x + 2, t.y + 2);
            await page.mouse.up();
            if (name === 'list') {
              await l.evaluate((el) => (el.scrollTop = el.scrollHeight));
              sameBox(b0, await box(l), 'list scrolled to the bottom');
              await l.evaluate((el) => (el.scrollTop = 0));
              sameBox(b0, await box(l), 'list scrolled to the top');
            }
            // AC-026 — 44px on a coarse pointer, 36px tall on a fine one.
            if (name !== 'list') {
              if (touch) expect(Math.min(b0.w, b0.h), `${name} on touch`).toBeGreaterThanOrEqual(44);
              else expect(b0.h, `${name} on a fine pointer`).toBeGreaterThanOrEqual(36);
            }
          }
          await expect(panel(page)).toBeVisible();
        });
      });
    }
  }
});

// The tiles in the first and last column of the first and last row.
async function cornerTiles(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const tiles = [...document.querySelectorAll('.app-grid-tool-wrap:not([data-favorite-copy]) [data-testid="tool-link"]')].map((a) => {
      const r = a.getBoundingClientRect();
      return { name: a.getAttribute('aria-label')!, x: Math.round(r.left), y: Math.round(r.top) };
    });
    const ys = [...new Set(tiles.map((t) => t.y))].sort((a, b) => a - b);
    const pick = new Set<string>();
    for (const y of [ys[0], ys[ys.length - 1]]) {
      const row = tiles.filter((t) => t.y === y).sort((a, b) => a.x - b.x);
      pick.add(row[0].name);
      pick.add(row[row.length - 1].name);
    }
    return [...pick];
  });
}

async function expectInsideViewport(page: Page, what: string) {
  const p = await box(panel(page));
  const vp = page.viewportSize()!;
  expect(p.x, `${what}: left`).toBeGreaterThanOrEqual(7.5);
  expect(p.y, `${what}: top`).toBeGreaterThanOrEqual(7.5);
  expect(p.x + p.w, `${what}: right`).toBeLessThanOrEqual(vp.width - 7.5);
  expect(p.y + p.h, `${what}: bottom`).toBeLessThanOrEqual(vp.height - 7.5);
  // No ancestor clips it: each corner of the panel is the panel.
  const hits = await page.evaluate(
    ({ x, y, w, h }) =>
      [
        [x + 12, y + 12],
        [x + w - 12, y + 12],
        [x + 12, y + h - 12],
        [x + w - 12, y + h - 12],
      ].map(([px, py]) => !!document.elementFromPoint(px, py)?.closest('[role="dialog"]')),
    p,
  );
  expect(hits, `${what}: a corner of the panel is covered or clipped`).toEqual([true, true, true, true]);
  return p;
}

test.describe('edge placement: four corners, flip and shift (AC-022)', () => {
  for (const { w, h } of WIDTHS.filter((x) => x.w >= 640)) {
    for (const density of ['large', 'compact'] as const) {
      for (const mode of MODES) {
        test(`${w} ${density} ${mode}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: mode });
          await openHistoryGrid(page, { w, h, density });
          for (const name of await cornerTiles(page)) {
            await statusOf(page, name).scrollIntoViewIfNeeded();
            await statusOf(page, name).click();
            await expect(panel(page)).toBeVisible();
            const p = await expectInsideViewport(page, name);
            expect(p.w).toBeCloseTo(Math.min(340, w - 32), 0);
            await page.keyboard.press('Escape');
            await expect(panel(page)).toHaveCount(0);
          }
          if (w === 820 && density === 'compact' && mode === 'dark') {
            // Step 2 — a Compact tile at the right edge: shifted inside.
            const names = await cornerTiles(page);
            await statusOf(page, names[1]).click();
            await page.screenshot({ path: `${SHOTS}/step-02-compact-edge-820-dark.png` });
            await page.keyboard.press('Escape');
          }
        });
      }
    }
    test(`${w}: a tile at the bottom edge opens the panel above it`, async ({ page }) => {
      await openHistoryGrid(page, { w, h, density: 'compact' });
      // Make the viewport end 60px below Nextcloud's status (a tile in the
      // last row): no room below, room above.
      const s0 = await box(statusOf(page, 'Nextcloud'));
      await page.setViewportSize({ width: w, height: Math.round(s0.y + s0.h + 60) });
      const s = await box(statusOf(page, 'Nextcloud'));
      await statusOf(page, 'Nextcloud').click();
      await expect(panel(page)).toBeVisible();
      const p = await expectInsideViewport(page, 'bottom edge');
      expect(p.y + p.h, 'flipped above the status').toBeLessThanOrEqual(s.y + 0.5);
    });
  }
});

test.describe('scrolling keeps the popover with its tile (AC-027)', () => {
  test('it moves with the tile and closes once the tile has left the view', async ({ page }) => {
    // Tall enough that the panel opens below Sonarr with room to spare.
    await openHistoryGrid(page, { w: 1440, h: 1400, density: 'compact' });
    await page.evaluate(() => {
      const add = document.createElement('div');
      add.style.height = '3000px';
      document.body.append(add);
    });
    await statusOf(page, 'Sonarr').click();
    await expect(panel(page)).toBeVisible();
    const gap = async () => (await box(panel(page))).y - (await box(statusOf(page, 'Sonarr'))).y;
    const g0 = await gap();
    const s0 = await box(statusOf(page, 'Sonarr'));
    await page.evaluate(() => window.scrollBy(0, 40));
    await expect.poll(async () => (await box(statusOf(page, 'Sonarr'))).y).toBeCloseTo(s0.y - 40, 0);
    await expect.poll(async () => Math.round(await gap())).toBe(Math.round(g0));
    await page.evaluate(() => window.scrollTo(0, 2500));
    await expect(panel(page)).toHaveCount(0);
  });
});

test.describe('phone: sheet with pinned header and footer (AC-023, AC-004)', () => {
  for (const mode of MODES) {
    test(`390 ${mode}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await openHistoryGrid(page, { w: 390, h: 844, density: 'compact' });
      const btn = statusOf(page, 'Immich');
      await btn.scrollIntoViewIfNeeded();
      // The hit area reaches 44px down from the status line, and never the name.
      const b = await box(btn);
      const hit = await page.evaluate(
        ({ x, y }) => {
          const el = document.elementFromPoint(x, y);
          return el?.closest('button')?.getAttribute('aria-label') ?? el?.tagName;
        },
        { x: b.x + 4, y: b.y + 43 },
      );
      expect(hit).toMatch(/^Status for Immich:/);
      const nameBox = await box(wrapOf(page, 'Immich').locator('.app-grid-tool-name'));
      expect(b.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.h - 0.5);
      await btn.tap();
      const sheet = panel(page);
      await expect(sheet).toBeVisible();
      const s = await box(sheet);
      expect(s.x).toBeCloseTo(0, 0);
      expect(s.w).toBeCloseTo(390, 0);
      expect(s.h).toBeLessThanOrEqual(844 * 0.85 + 0.5);
      expect(s.y + s.h).toBeCloseTo(844, 0);
      await expect(page.getByTestId('status-popover-backdrop')).toBeVisible();
      const list = sheet.getByRole('region', { name: 'Last 20 checks' });
      await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
      for (const l of [sheet.getByRole('button', { name: 'Close' }), sheet.getByRole('link', { name: /Open app/ })]) {
        await expect(l).toBeInViewport({ ratio: 1 });
        const c = await box(l);
        expect(Math.min(c.w, c.h)).toBeGreaterThanOrEqual(44);
      }
      if (mode === 'light') await page.screenshot({ path: `${SHOTS}/step-03-sheet-slow-390-light.png` });
      await sheet.getByRole('button', { name: 'Close' }).tap();
      await expect(sheet).toHaveCount(0);
      await expect(btn).toBeFocused();
    });
  }

  test('a tap on the dimmed page closes the sheet', async ({ page }) => {
    await openHistoryGrid(page, { w: 390, h: 844, density: 'compact' });
    await statusOf(page, 'Immich').tap();
    await expect(panel(page)).toBeVisible();
    await page.mouse.click(195, 40);
    await expect(panel(page)).toHaveCount(0);
  });
});

test.describe('keyboard (AC-007, AC-024, AC-025)', () => {
  test.use({ hasTouch: false });
  test('keyboard: open, move, scroll the list, close, focus returns', async ({ page }) => {
    await openHistoryGrid(page, { w: 820, h: 1180, density: 'compact' });
    await wrapOf(page, 'Sonarr').getByTestId('tool-link').focus();
    await page.keyboard.press('Tab');
    await expect(statusOf(page, 'Sonarr')).toBeFocused();
    await expect(statusOf(page, 'Sonarr')).toHaveAccessibleName('Status for Sonarr: Down, 30 minutes');
    await page.keyboard.press('Enter');
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Sonarr' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(panel(page).getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Tab');
    const list = panel(page).getByRole('region', { name: 'Last 20 checks' });
    await expect(list).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press('Tab');
    await expect(panel(page).getByRole('link', { name: /Open app/ })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(statusOf(page, 'Sonarr')).toBeFocused();

    // Tab past Open app: the popover closes and focus moves on to the next tile.
    await page.keyboard.press('Space');
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Sonarr' })).toBeFocused();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    await expect(panel(page).getByRole('link', { name: /Open app/ })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(panel(page)).toHaveCount(0);
    await expect(wrapOf(page, 'App 1').getByTestId('tool-link')).toBeFocused();
  });

  test('one panel at a time; pressing outside closes it', async ({ page }) => {
    await openHistoryGrid(page, { w: 1440, h: 900, density: 'large' });
    await statusOf(page, 'Sonarr').click();
    await expect(panel(page)).toHaveAccessibleName('Sonarr status');
    await statusOf(page, 'Radarr').click();
    await expect(panel(page)).toHaveAccessibleName('Radarr status');
    await expect(panel(page)).toHaveCount(1);
    await page.mouse.click(1400, 880);
    await expect(panel(page)).toHaveCount(0);
  });
});

test.describe('five states (AC-016 – AC-020)', () => {
  for (const role of ['admin', 'member'] as const) {
    test(`${role}`, async ({ page }) => {
      await openHistoryGrid(page, { w: 820, h: 1180, density: 'compact', role });
      const expected: [string, string, string][] = [
        ['Radarr', '✓︎ Online', 'Answered in 41 ms'],
        ['Immich', '▲︎ Slow', 'Answered in 1.9 s. Slow means over 1 s.'],
        ['Sonarr', '✕︎ Down', 'Down for 30 minutes'],
        ['Grafana', '?︎ Not monitored', "homepad doesn't check this app, so there's no history."],
        ['Nextcloud', '?︎ Unknown', 'homepad has no result for this app yet.'],
      ];
      for (const [name, word, detail] of expected) {
        await statusOf(page, name).click();
        const p = panel(page);
        await expect(p).toHaveAccessibleName(`${name} status`);
        await expect(p.getByTestId('status-panel-word')).toHaveText(word);
        await expect(p.getByTestId('status-panel-detail')).toContainText(detail);
        if (name === 'Grafana') {
          await expect(p).toContainText(role === 'admin' ? 'To start checking it, add a Gatus key when you edit the app.' : 'An admin can turn on checks for it.');
          await expect(p.locator('[data-section="uptime"], [data-section="list"], [data-section="meta"]')).toHaveCount(0);
          if (role === 'member') await page.screenshot({ path: `${SHOTS}/step-04-not-monitored-820-light.png` });
        }
        if (name === 'Nextcloud') await expect(p.locator('[data-section="uptime"], [data-section="list"]')).toHaveCount(0);
        // AC-033 — no "Open in Gatus", for anyone, in any state.
        await expect(p.getByRole('link')).toHaveText([/^Open app/]);
        // SPEC-edit-mode-controls AC-027 — the one button is Close, an icon.
        await expect(p.getByRole('button')).toHaveCount(1);
        await expect(p.getByRole('button')).toHaveAccessibleName('Close');
        await expect(p).not.toContainText('Open in Gatus');
        await page.keyboard.press('Escape');
        await expect(p).toHaveCount(0);
      }
    });
  }

  test('Unknown at 390 dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openHistoryGrid(page, { w: 390, h: 844, density: 'compact' });
    await statusOf(page, 'Nextcloud').scrollIntoViewIfNeeded();
    await statusOf(page, 'Nextcloud').tap();
    await expect(panel(page).getByTestId('status-panel-word')).toHaveText('?︎ Unknown');
    await page.screenshot({ path: `${SHOTS}/step-05-unknown-390-dark.png` });
  });
});

test.describe('slow checks (AC-037)', () => {
  test('amber cells in the panel strip and the tile strip; "▲︎ Slow" rows', async ({ page }) => {
    await openHistoryGrid(page, { w: 1440, h: 900, density: 'compact' });
    const tileCells = wrapOf(page, 'Immich').locator('[data-testid="uptime-sparkline"] [data-slot="status-meter-cell"]');
    await expect(tileCells.and(page.locator('[data-state="slow"]'))).toHaveCount(5);
    await statusOf(page, 'Immich').click();
    const p = panel(page);
    await expect(p.locator('[data-slot="status-meter-cell"][data-state="slow"]')).toHaveCount(5);
    await expect(p.getByRole('img', { name: 'Last 20 checks: 15 passed, 5 slow; latest slow' })).toBeVisible();
    const first = p.getByRole('list', { name: 'Last 20 checks' }).getByRole('listitem').first();
    await expect(first).toHaveText(/13:39\s*▲︎ Slow\s*1\.9 s/);
    // The amber cell is the --warning fill.
    const fills = await page.evaluate(() => {
      const cell = document.querySelector('[role="dialog"] [data-state="slow"]')!;
      const probe = document.createElement('span');
      probe.style.color = 'var(--warning)';
      document.body.append(probe);
      const want = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(cell).backgroundColor, want];
    });
    expect(fills[0]).toBe(fills[1]);
  });
});

test.describe('live updates (AC-012)', () => {
  test('the open panel updates on a poll', async ({ page }) => {
    await openHistoryGrid(page, { w: 1440, h: 900, density: 'compact' });
    await statusOf(page, 'Radarr').click();
    const p = panel(page);
    await expect(p.getByTestId('status-panel-uptime')).toContainText('24 hours100%');
    const rows = p.getByRole('list', { name: /checks so far$/ }).getByRole('listitem');
    await expect(rows).toHaveCount(4);
    const before = await box(p);
    const services = all().map((s) =>
      s.name === 'Radarr'
        ? {
            ...s,
            uptimeWindows: { '24h': 0.981, '7d': 0.999, '30d': 0.9993 },
            uptimeChecks: [
              ...(s.uptimeChecks as unknown[]),
              { success: false, timestamp: new Date(HISTORY_NOW - 2_000).toISOString() },
            ],
          }
        : s,
    );
    await poll(page, services);
    await expect(p.getByTestId('status-panel-uptime')).toContainText('24 hours98.1%');
    await expect(p.getByTestId('status-panel-uptime')).toContainText('30 days99.9%');
    const rows5 = p.getByRole('list', { name: '5 checks so far' }).getByRole('listitem');
    await expect(rows5).toHaveCount(5);
    await expect(rows5.first()).toContainText('Failed');
    sameBox(before, await box(p), 'panel after a poll');
    // Nothing is announced (D-9): the panel holds no live region.
    await expect(p.locator('[aria-live], [role="status"], [role="alert"]')).toHaveCount(0);
  });
});

test.describe('stale line (AC-014)', () => {
  test('the API stops answering for 16 minutes', async ({ page }) => {
    const { services, categories } = makeHistoryTiles();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.install({ time: HISTORY_NOW });
    const { mockApi } = await import('./mockApi');
    await mockApi(page, services, categories, 'member', 'compact');
    await page.goto('/');
    await page.getByTestId('tool-link').first().waitFor();
    await statusOf(page, 'Sonarr').click();
    const line = panel(page).getByTestId('status-panel-updated');
    await expect(line).toHaveText('Updated 13:40');
    const b0 = await box(line);
    await page.route('**/api/services', (r) => r.fulfill({ status: 503, body: '' }));
    await page.clock.fastForward(16 * 60_000);
    await expect(line).toHaveText('◷︎ Status may be out of date (last updated 16 min ago)');
    sameBox(b0, await box(line), 'the Updated line');
  });
});

test.describe('reduced motion (AC-028)', () => {
  for (const w of [390, 1440]) {
    test(`${w}: nothing animates`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openHistoryGrid(page, { w, h: 900, density: 'compact' });
      await statusOf(page, 'Sonarr').click();
      await expect(panel(page)).toBeVisible();
      // theme-base turns every transition into a 0.01ms one under reduced
      // motion; the registry popup's open transition is the only one the
      // feature has (D-10). Nothing may take longer than that.
      const slow = await page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => {
            const t = (a.effect as KeyframeEffect | null)?.target;
            return t instanceof Element && !!t.closest('[role="dialog"], .status-popover-positioner, .status-popover-backdrop, .app-grid-tool-wrap');
          })
          .map((a) => ({ what: (a as CSSTransition).transitionProperty ?? (a as CSSAnimation).animationName, ms: Number(a.effect?.getTiming().duration ?? 0) }))
          .filter((a) => a.ms > 0.01),
      );
      expect(slow).toEqual([]);
    });
  }
});

test.describe('accessibility in the browser (AC-026, TC-012)', () => {
  for (const { w, h } of WIDTHS) {
    for (const mode of MODES) {
      test(`${w} ${mode}: axe finds no serious issue and no contrast failure in the open panel`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: mode });
        await openHistoryGrid(page, { w, h, density: 'compact' });
        for (const name of ['Sonarr', 'Immich', 'Grafana']) {
          await statusOf(page, name).scrollIntoViewIfNeeded();
          await statusOf(page, name).click();
          await expect(panel(page)).toBeVisible();
          await page.addScriptTag({ path: resolve(process.cwd(), 'node_modules/axe-core/axe.min.js') });
          const res = await page.evaluate(async () => {
            const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; impact: string; nodes: { html: string }[] }[] }> } }).axe;
            return axe.run({ include: [['[role="dialog"]']] }, { resultTypes: ['violations'] });
          });
          const bad = res.violations.filter((v) => v.id === 'color-contrast' || v.impact === 'serious' || v.impact === 'critical');
          expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`), name).toEqual([]);
          // The strip's cells: 3:1 against the panel (WCAG 1.4.11).
          const ratios = await page.evaluate(() => {
            const lum = (c: string) => {
              const m = c.match(/[\d.]+/g)!.map(Number);
              const f = (v: number) => {
                const s = v / 255;
                return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
              };
              return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
            };
            const toRgb = (c: string) => {
              const cv = document.createElement('canvas').getContext('2d')!;
              cv.fillStyle = c;
              cv.fillRect(0, 0, 1, 1);
              const d = cv.getImageData(0, 0, 1, 1).data;
              return `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
            };
            const dialog = document.querySelector('[role="dialog"]')!;
            const bg = lum(toRgb(getComputedStyle(dialog).backgroundColor));
            return [...dialog.querySelectorAll('[data-slot="status-meter-cell"]')].map((c) => {
              const l = lum(toRgb(getComputedStyle(c).backgroundColor));
              return (Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05);
            });
          });
          for (const r of ratios) expect(r, `${name} strip cell contrast`).toBeGreaterThanOrEqual(3);
          await page.keyboard.press('Escape');
          await expect(panel(page)).toHaveCount(0);
        }
      });
    }
  }
});

test.describe('arrange mode (AC-006)', () => {
  test('the status is inert while arranging and drawn the same', async ({ page }) => {
    await openHistoryGrid(page, { w: 1440, h: 900, density: 'large' });
    const mark = wrapOf(page, 'Sonarr').getByTestId('tile-status');
    // Measured in its tile: arranging adds the toolbar above the grid
    // (SPEC-edit-mode-controls, for members too), which moves every tile down.
    const inTile = async () => {
      const [m, t] = [await box(mark), await box(wrapOf(page, 'Sonarr'))];
      return { ...m, x: m.x - t.x, y: m.y - t.y };
    };
    const before = await inTile();
    const { enterArrange } = await import('./mockApi');
    await enterArrange(page);
    await expect(statusOf(page, 'Sonarr')).toHaveCount(0);
    sameBox(before, await inTile(), 'status mark in arrange mode');
    await expect(mark).toHaveAttribute('role', 'img');
    await mark.click({ force: true });
    await expect(panel(page)).toHaveCount(0);
  });
});

