import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { installRgba } from './colour';
import { makeBoxes, mockApi } from './mockApi';
import { chooseFromGearMenu } from './menus';

// Design system colours compute as oklch(): read them with window.__rgba (colour.ts).
test.beforeEach(async ({ page }) => installRgba(page));

// SPEC-dashboard-empty-loading — the loading skeleton in a real browser.
// AC-002 (ghost tiles measure as real ones), AC-003 (no layout shift with a
// matching cache), AC-004 (the fallback keeps the first box and column), AC-006
// (the shape is written after a
// load), AC-007 (motion and reduced transparency), AC-008 (ghost contrast),
// AC-020 (a collapsed box is its header row only).
// SPEC-favorites-recents AC-021 (a Favorites box loads with no shift, per role
// and width) and AC-018/AC-022 (an old cache that says the Recently opened row
// drew draws no row; that row is gone).
//
// The "returning visit" is real: a first load writes the shape cache, a reload
// holds GET /api/services so the skeleton stays up, and the release swaps in
// the grid. jsdom has no layout, so only this gate can see any of it.

const SHAPE_KEY = 'homepad.gridShape';

type BoxSnap = { x: number; y: number; w: number; h: number; cols: number[]; tile: { w: number; h: number } | null };
type Snap = { boxes: BoxSnap[]; footerTop: number; sectionTop: number };

// The real fixture: a 30-app box beside a 3-app box, then an empty full box.
const FIXTURE = makeBoxes([
  { width: 6, tools: Array.from({ length: 30 }, (_, i) => `App ${i + 1}`) },
  { width: 6, tools: ['Plex', 'Sonarr', 'Radarr'] },
  { width: 12, tools: [] },
]);

async function setup(
  page: Page,
  opts: {
    width: number;
    density?: 'large' | 'compact' | 'list';
    kid?: boolean;
    // SPEC-favorites-recents — star three apps (two in the 30-app box, one in
    // the 3-app box), so the grid opens with a Favorites box.
    favorites?: boolean;
    // An entry from before 18.12.0 (the Recently opened list) on this device.
    legacyRecent?: boolean;
    healthBar?: boolean;
    admin?: boolean;
  } = { width: 1440 },
) {
  await page.setViewportSize({ width: opts.width, height: 900 });
  const FAVS = new Set(['svc-2', 'svc-5', 'svc-32']);
  const services = opts.favorites
    ? FIXTURE.services.map((s) => ({ ...s, favorite: FAVS.has(s.id) }))
    : FIXTURE.services;
  await mockApi(page, services, FIXTURE.categories, 'member', opts.density ?? 'large');
  // SPEC-health-widget §4.5 (#745) — the health widget now holds its loaded
  // height while services load, so the adult cases below are page-level too
  // (closing SPEC-dashboard-empty-loading §8.1). The account here is an 18.7
  // shape (showHealthBar, no hiddenWidgets), which the app maps itself.
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: opts.kid
        ? { id: 'kid-1', email: '', role: 'kid', themePref: 'system', showHealthBar: !!opts.healthBar }
        : {
            id: 'u1',
            email: 'nani@ohana.test',
            role: opts.admin ? 'admin' : 'member',
            themePref: 'system',
            showHealthBar: !!opts.healthBar,
          },
    }),
  );
  if (opts.legacyRecent) {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('homepad.recentlyOpened', JSON.stringify(['svc-1', 'svc-31']));
      }
    });
  }
  // Sum every layout-shift from the moment the test says "start" (the first
  // paint of the skeleton) — see clsSince().
  await page.addInitScript(() => {
    const w = window as unknown as { __cls: number };
    w.__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
        if (!e.hadRecentInput) w.__cls += e.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  let release: (() => void) | null = null;
  let held: Promise<void> | null = null;
  await page.route('**/api/services', async (route) => {
    if (held) await held;
    await route.fulfill({ json: { services } });
  });
  return {
    hold() {
      held = new Promise<void>((r) => (release = r));
    },
    release() {
      release?.();
      held = null;
    },
  };
}

const frames = (page: Page) =>
  page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

async function snap(page: Page, gridSelector: string): Promise<Snap> {
  return page.evaluate((sel) => {
    const grid = document.querySelector(sel)!;
    const boxes = Array.from(grid.querySelectorAll(':scope > .app-grid-box')).map((b) => {
      const r = b.getBoundingClientRect();
      const cols = Array.from(
        new Set(
          Array.from(b.querySelectorAll('.app-grid-tool-wrap')).map((t) =>
            Math.round(t.getBoundingClientRect().left),
          ),
        ),
      ).sort((a, c) => a - c);
      const t = b.querySelector('.app-grid-tool')?.getBoundingClientRect();
      return {
        x: r.left,
        y: r.top + window.scrollY,
        w: r.width,
        h: r.height,
        cols,
        tile: t ? { w: t.width, h: t.height } : null,
      };
    });
    const footer = document.querySelector('[data-testid="app-footer"]')!.getBoundingClientRect();
    const section = grid.closest('section:not(.app-grid-box)')!.getBoundingClientRect();
    return { boxes, footerTop: footer.top + window.scrollY, sectionTop: section.top + window.scrollY };
  }, gridSelector);
}
const SKELETON = '[data-testid="app-grid-loading"] .app-grid';
const REAL = '[data-testid="app-grid"]';

// First visit: let the grid load and write its shape (debounced 500 ms).
async function firstVisit(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('app-grid')).toBeVisible();
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), SHAPE_KEY), { timeout: 3000 }).not.toBeNull();
}

// Reload with services held; return the skeleton snapshot, the loaded one, and
// the layout shift summed from the skeleton's first paint to the loaded grid.
async function returningVisit(page: Page, api: Awaited<ReturnType<typeof setup>>) {
  api.hold();
  await page.reload();
  await expect(page.getByTestId('app-grid-loading')).toBeVisible();
  await frames(page);
  const skeleton = await snap(page, SKELETON);
  const base = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  api.release();
  await expect(page.getByTestId('app-grid')).toBeVisible();
  await frames(page);
  await page.waitForTimeout(200);
  const real = await snap(page, REAL);
  const cls = (await page.evaluate(() => (window as unknown as { __cls: number }).__cls)) - base;
  return { skeleton, real, cls };
}

// The grid's own placement: a box's top measured from the top of the content
// section that holds the grid. Used for adults, whose health panel (StatusBar)
// grows when services arrive and moves the whole section — see the spec's
// AC-003 note; the skeleton cannot and does not try to hide that.
const relY = (s: Snap, i: number) => s.boxes[i].y - s.sectionTop;

function expectSameGrid(skeleton: Snap, real: Snap, y: (s: Snap, i: number) => number) {
  expect(skeleton.boxes).toHaveLength(real.boxes.length);
  for (let i = 0; i < real.boxes.length; i++) {
    expect(Math.abs(skeleton.boxes[i].x - real.boxes[i].x)).toBeLessThanOrEqual(1);
    expect(Math.abs(y(skeleton, i) - y(real, i))).toBeLessThanOrEqual(1);
    expect(skeleton.boxes[i].cols).toEqual(real.boxes[i].cols);
    expect(Math.abs(skeleton.boxes[i].w - real.boxes[i].w)).toBeLessThanOrEqual(1);
    expect(Math.abs(skeleton.boxes[i].h - real.boxes[i].h)).toBeLessThanOrEqual(1);
  }
}

test.describe('dashboard skeleton — geometry (AC-002, AC-003, AC-005)', () => {
  for (const width of [390, 1440, 1920]) {
    // A kid has no health panel (SPEC-kid-accounts OQ-3), so nothing else on the
    // page changes height on load: the page-level layout-shift sum is the
    // skeleton's alone.
    test(`a matching cache loads with no layout shift at ${width}px (AC-003, page level)`, async ({ page }) => {
      const api = await setup(page, { width, kid: true });
      await firstVisit(page);
      const { skeleton, real, cls } = await returningVisit(page, api);
      expect(cls).toBeLessThan(0.01);
      // Every box corner, size and tile column holds, and so does the footer.
      expectSameGrid(skeleton, real, (s, i) => s.boxes[i].y);
      expect(Math.abs(skeleton.footerTop - real.footerTop)).toBeLessThanOrEqual(1);
    });

    // SPEC-health-widget AC-024 — with the health widget's space held, an
    // adult's page doesn't move either, with or without its details.
    for (const healthBar of [true, false]) {
      test(`a matching cache: an adult's page loads with no layout shift at ${width}px, details ${healthBar ? 'on' : 'off'} (AC-003, page level)`, async ({
        page,
      }) => {
        const api = await setup(page, { width, healthBar });
        await firstVisit(page);
        const { skeleton, real, cls } = await returningVisit(page, api);
        expect(cls).toBeLessThan(0.01);
        expectSameGrid(skeleton, real, (s, i) => s.boxes[i].y);
        expect(Math.abs(skeleton.footerTop - real.footerTop)).toBeLessThanOrEqual(1);
      });
    }
  }

  // The admin's empty box carries the Browse the App Library button; the
  // skeleton reserves its height so that box does not grow on load.
  test("a matching cache: an admin's grid, empty box and all, does not move (AC-003)", async ({ page }) => {
    const api = await setup(page, { width: 1440, admin: true });
    await firstVisit(page);
    await expect(page.getByTestId('box-add-from-library')).toBeVisible();
    const { skeleton, real } = await returningVisit(page, api);
    expectSameGrid(skeleton, real, relY);
    // … and the grid ends where it did: the footer holds relative to the section.
    const below = (x: Snap) => x.footerTop - x.sectionTop;
    expect(Math.abs(below(skeleton) - below(real))).toBeLessThanOrEqual(1);
  });

  const cases: { density: 'large' | 'compact' | 'list'; width: number; kid?: boolean }[] = [
    { density: 'large', width: 1440 },
    { density: 'compact', width: 1440 },
    { density: 'list', width: 1440 },
    { density: 'large', width: 390 },
    { density: 'compact', width: 390 },
    { density: 'list', width: 390 },
    { density: 'large', width: 1440, kid: true },
  ];
  for (const c of cases) {
    test(`a ghost tile measures as a real one: ${c.kid ? 'kid ' : ''}${c.density} at ${c.width}px (AC-002)`, async ({
      page,
    }) => {
      const api = await setup(page, c);
      await firstVisit(page);
      const { skeleton, real } = await returningVisit(page, api);
      const g = skeleton.boxes[0].tile!;
      const r = real.boxes[0].tile!;
      expect(Math.abs(g.w - r.w)).toBeLessThanOrEqual(1);
      expect(Math.abs(g.h - r.h)).toBeLessThanOrEqual(1);
      // SPEC-box-layout-fill §3.4 — tiles fill their box: at least the
      // density's minimum (was a fixed 190 / 236px).
      if (c.density === 'large' && c.width === 1440) expect(g.w).toBeGreaterThanOrEqual(176);
      if (c.density === 'compact' && c.width === 1440) {
        expect(g.w).toBeGreaterThanOrEqual(208);
        expect(Math.round(g.h)).toBe(68);
      }
      if (c.density === 'list') expect(Math.round(g.h)).toBe(44);
      // The kid's grid is Large whatever the device cache says.
      if (c.kid) {
        await expect(page.locator(REAL)).toHaveAttribute('data-density', 'large');
      }
    });
  }

  // SPEC-favorites-recents AC-018, AC-022 — a device that last loaded 18.11
  // has a shape saying the row drew, and the old list. The skeleton draws no
  // row, the grid draws none, the old key goes, and nothing moves.
  test('an old cache that says Recently opened drew: no row anywhere, the old key goes, no shift', async ({ page }) => {
    const api = await setup(page, { width: 1440, kid: true, legacyRecent: true });
    await page.addInitScript((k) => {
      if (!sessionStorage.getItem('shape-seeded')) {
        sessionStorage.setItem('shape-seeded', '1');
        localStorage.setItem(
          k,
          JSON.stringify({
            v: 1,
            user: 'kid-1',
            recent: true,
            boxes: [
              { span: 6, count: 30, collapsed: false },
              { span: 6, count: 3, collapsed: false },
              { span: 12, count: 0, collapsed: false },
            ],
          }),
        );
      }
    }, SHAPE_KEY);
    api.hold();
    await page.goto('/');
    await expect(page.getByTestId('app-grid-loading')).toBeVisible();
    await frames(page);
    const skeleton = await snap(page, SKELETON);
    const base = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    expect(await page.locator('[class*="recently-opened"], [data-testid^="recently-opened"], [data-testid="skeleton-recent"]').count()).toBe(0);
    api.release();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await frames(page);
    await page.waitForTimeout(200);
    const real = await snap(page, REAL);
    const cls = (await page.evaluate(() => (window as unknown as { __cls: number }).__cls)) - base;
    expect(cls).toBeLessThan(0.01);
    expectSameGrid(skeleton, real, (s, i) => s.boxes[i].y);
    expect(await page.locator('[class*="recently-opened"], [data-testid^="recently-opened"]').count()).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('homepad.recentlyOpened'))).toBeNull();
    // The next shape is written without the flag.
    await expect
      .poll(async () => JSON.parse((await page.evaluate((k) => localStorage.getItem(k), SHAPE_KEY))!))
      .not.toHaveProperty('recent');
  });
});

// SPEC-favorites-recents AC-021, AC-022 (TC-012) — the Favorites box is a box
// in the cached shape, so a returning visit draws it first, at its size, and
// nothing moves, for each role and width.
test.describe('dashboard skeleton — the Favorites box (SPEC-favorites-recents AC-021)', () => {
  for (const width of [390, 1024, 1440, 1920]) {
    for (const role of ['admin', 'member', 'kid'] as const) {
      test(`${role} at ${width}px: a warm cache with a Favorites box loads with no layout shift`, async ({ page }) => {
        const api = await setup(page, { width, favorites: true, kid: role === 'kid', admin: role === 'admin' });
        await firstVisit(page);
        await expect(page.getByTestId('favorites-box')).toBeVisible();
        const stored = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), SHAPE_KEY))!);
        expect(stored.boxes).toHaveLength(4);
        // SPEC-box-layout-fill §5.8 — version 2: the Favorites box is Auto.
        expect(stored.boxes[0]).toEqual({ across: 0, count: 3, collapsed: false, favorites: true });
        const { skeleton, real, cls } = await returningVisit(page, api);
        expect(cls).toBeLessThan(0.01);
        expectSameGrid(skeleton, real, (s, i) => s.boxes[i].y);
        expect(Math.abs(skeleton.footerTop - real.footerTop)).toBeLessThanOrEqual(1);
      });
    }
  }

  test('arranging then Done writes the shape once, with the star made while arranging', async ({ page }) => {
    await setup(page, { width: 1440, favorites: true, admin: true });
    await firstVisit(page);
    const before = await page.evaluate((k) => localStorage.getItem(k), SHAPE_KEY);
    let writes = 0;
    await page.exposeFunction('__shapeWrite', () => {
      writes += 1;
    });
    await page.evaluate((k) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === k) (window as unknown as { __shapeWrite: () => void }).__shapeWrite();
        return set.call(this, key, value);
      };
    }, SHAPE_KEY);
    await chooseFromGearMenu(page, 'gear-edit-dashboard');
    // Radarr (svc-33) is not starred yet: star it in its own box.
    await page.locator('[data-box-id="cat-2"] [data-service-id="svc-33"] [data-testid="tile-favorite"]').click();
    await expect(page.locator('[data-testid="favorites-box"] [data-service-id="svc-33"]')).toBeVisible();
    await page.waitForTimeout(800);
    expect(writes).toBe(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), SHAPE_KEY)).toBe(before);
    await page.getByTestId('exit-edit-mode').click();
    await expect.poll(() => writes, { timeout: 3000 }).toBe(1);
    await page.waitForTimeout(800);
    expect(writes).toBe(1);
    const stored = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), SHAPE_KEY))!);
    expect(stored.boxes[0].count).toBe(4);
  });
});

test.describe('dashboard skeleton — the fallback (AC-004, AC-019)', () => {
  const firstColumn = (s: Snap) => s.boxes[0].cols[0];

  test('with no cache the first box top and first tile column still land where the grid puts them', async ({
    page,
  }) => {
    const api = await setup(page, { width: 1440 });
    api.hold();
    await page.goto('/');
    await expect(page.getByTestId('app-grid-loading')).toBeVisible();
    const skeleton = await snap(page, SKELETON);
    expect(skeleton.boxes).toHaveLength(3); // two half boxes and one full box
    api.release();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    const real = await snap(page, REAL);
    expect(Math.abs(relY(skeleton, 0) - relY(real, 0))).toBeLessThanOrEqual(1);
    expect(Math.abs(firstColumn(skeleton) - firstColumn(real))).toBeLessThanOrEqual(1);
  });

  test('a cache for another user draws the fallback, never that user\'s shape', async ({ page }) => {
    const api = await setup(page, { width: 1440 });
    await page.addInitScript((k) => {
      localStorage.setItem(
        k,
        JSON.stringify({ v: 1, user: 'someone-else', boxes: [{ span: 12, count: 40, collapsed: false }] }),
      );
    }, SHAPE_KEY);
    api.hold();
    await page.goto('/');
    await expect(page.getByTestId('app-grid-loading')).toBeVisible();
    const skeleton = await snap(page, SKELETON);
    expect(skeleton.boxes).toHaveLength(3);
    api.release();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    const real = await snap(page, REAL);
    expect(Math.abs(relY(skeleton, 0) - relY(real, 0))).toBeLessThanOrEqual(1);
    expect(Math.abs(firstColumn(skeleton) - firstColumn(real))).toBeLessThanOrEqual(1);
    // The next load overwrites it with this user's shape.
    await expect
      .poll(async () => JSON.parse((await page.evaluate((k) => localStorage.getItem(k), SHAPE_KEY))!).user)
      .toBe('u1');
  });

  test('a collapsed box draws as its header row only, at its full width (AC-020)', async ({ page }) => {
    const api = await setup(page, { width: 1440 });
    await page.addInitScript((k) => {
      localStorage.setItem(
        k,
        JSON.stringify({
          v: 1,
          user: 'u1',
          boxes: [
            { span: 6, count: 30, collapsed: true },
            { span: 6, count: 30, collapsed: false },
          ],
        }),
      );
    }, SHAPE_KEY);
    api.hold();
    await page.goto('/');
    await expect(page.getByTestId('app-grid-loading')).toBeVisible();
    const s = await snap(page, SKELETON);
    expect(s.boxes[0].tile).toBeNull();
    expect(Math.abs(s.boxes[0].w - s.boxes[1].w)).toBeLessThanOrEqual(1);
    const header = await page.locator(`${SKELETON} .app-grid-box`).first().locator('.app-grid-box-header').boundingBox();
    // Header plus the box's 16px padding top and bottom, nothing more.
    expect(Math.abs(s.boxes[0].h - (header!.height + 32))).toBeLessThanOrEqual(1);
  });
});

// SPEC-group-header-collapse AC-018 — the real folded state reaches the cache,
// and a returning visit draws that box header-only, so nothing moves when the
// grid (and the saved set) arrive.
test.describe('dashboard skeleton — a folded box (SPEC-group-header-collapse AC-018)', () => {
  async function withFoldedSet(page: Page) {
    let release: (() => void) | null = null;
    let held: Promise<void> | null = null;
    // Registered after setup's mocks, so it wins: the 3-app box is folded.
    await page.route('**/api/me/collapsed-categories', async (route) => {
      if (held) await held;
      await route.fulfill({ json: { collapsed: ['cat-2'] } });
    });
    return {
      hold() {
        held = new Promise<void>((r) => (release = r));
      },
      release() {
        release?.();
        held = null;
      },
    };
  }
  const storedFolds = (page: Page) =>
    page.evaluate((k) => {
      const raw = localStorage.getItem(k);
      return raw ? (JSON.parse(raw) as { boxes: { collapsed: boolean }[] }).boxes.map((b) => b.collapsed) : null;
    }, SHAPE_KEY);

  test('while the saved set loads, the folded box is header-only and the swap shifts nothing (page level)', async ({
    page,
  }) => {
    await setup(page, { width: 1440 });
    const set = await withFoldedSet(page);
    await firstVisit(page);
    await expect.poll(() => storedFolds(page)).toEqual([false, true, false]);
    // Hold only the set: services land first, so the health panel has its
    // loaded height before the skeleton is measured, and the swap below is the
    // collapse wait alone.
    set.hold();
    const services = page.waitForResponse('**/api/services');
    await page.reload();
    await services;
    await expect(page.getByTestId('app-grid-loading')).toBeVisible();
    await frames(page);
    await page.waitForTimeout(100);
    const skeleton = await snap(page, SKELETON);
    expect(skeleton.boxes[1].tile).toBeNull();
    const base = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    set.release();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await frames(page);
    await page.waitForTimeout(200);
    const real = await snap(page, REAL);
    const cls = (await page.evaluate(() => (window as unknown as { __cls: number }).__cls)) - base;
    expect(real.boxes[1].tile).toBeNull();
    expect(cls).toBeLessThan(0.01);
    expectSameGrid(skeleton, real, (s, i) => s.boxes[i].y);
    expect(Math.abs(skeleton.footerTop - real.footerTop)).toBeLessThanOrEqual(1);
  });

  for (const density of ['large', 'compact', 'list'] as const) {
    test(`with services held too, the grid does not move inside its section at ${density} (AC-018)`, async ({ page }) => {
      const api = await setup(page, { width: 1440, density });
      await withFoldedSet(page);
      await firstVisit(page);
      await expect.poll(() => storedFolds(page)).toEqual([false, true, false]);
      const { skeleton, real } = await returningVisit(page, api);
      expect(skeleton.boxes[1].tile).toBeNull();
      expectSameGrid(skeleton, real, relY);
    });
  }
});

test.describe('dashboard skeleton — motion, transparency, contrast (AC-007, AC-008)', () => {
  test('reduced motion: nothing under the skeleton animates', async ({ page }) => {
    const api = await setup(page, { width: 1440 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    api.hold();
    await page.goto('/');
    await expect(page.getByTestId('app-grid-loading')).toBeVisible();
    const r = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="app-grid-loading"]')!;
      const running = document
        .getAnimations()
        .filter((a) => {
          const t = (a.effect as KeyframeEffect | null)?.target;
          return t instanceof Element && root.contains(t);
        }).length;
      const ghost = root.querySelector('.app-grid-skel')!;
      const bar = root.querySelector('.app-grid-skel-bar')!;
      return {
        running,
        ghost: getComputedStyle(ghost).animationName,
        bar: getComputedStyle(bar, '::before').animationName,
      };
    });
    expect(r).toEqual({ running: 0, ghost: 'none', bar: 'none' });
    api.release();
  });

  test('no-preference: the shimmer animates opacity only', async ({ page }) => {
    const api = await setup(page, { width: 1440 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    api.hold();
    await page.goto('/');
    await expect(page.getByTestId('app-grid-loading')).toBeVisible();
    const props = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="app-grid-loading"]')!;
      const anims = document.getAnimations().filter((a) => {
        const t = (a.effect as KeyframeEffect | null)?.target;
        return t instanceof Element && root.contains(t);
      });
      const keys = new Set<string>();
      for (const a of anims) {
        for (const k of (a.effect as KeyframeEffect).getKeyframes()) {
          for (const p of Object.keys(k)) if (!['offset', 'computedOffset', 'easing', 'composite'].includes(p)) keys.add(p);
        }
      }
      return { count: anims.length, keys: [...keys] };
    });
    expect(props.count).toBeGreaterThan(0);
    expect(props.keys).toEqual(['opacity']);
    api.release();
  });

  test('reduced transparency: ghost boxes follow the real boxes\' near-solid rule', async ({ page }) => {
    const api = await setup(page, { width: 1440 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
    });
    api.hold();
    await page.goto('/');
    await expect(page.getByTestId('app-grid-loading')).toBeVisible();
    const look = (sel: string) =>
      page.evaluate((s) => {
        const cs = getComputedStyle(document.querySelector(s)!);
        return { bg: cs.backgroundColor, filter: cs.backdropFilter };
      }, sel);
    const ghost = await look(`${SKELETON} > .app-grid-box`);
    api.release();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    const real = await look(`${REAL} > .app-grid-box`);
    expect(ghost).toEqual(real);
    expect(ghost.filter).toBe('none');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`ghost shapes keep 3:1 against the box in ${scheme} mode (AC-008)`, async ({ page }) => {
      const api = await setup(page, { width: 1440 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      api.hold();
      await page.goto('/');
      await expect(page.getByTestId('app-grid-loading')).toBeVisible();
      const ratio = await page.evaluate(() => {
        const parse = (c: string) => {
          const m = (window as unknown as { __rgba: (c: string) => number[] }).__rgba(c);
          return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 };
        };
        const over = (top: string, under: string) => {
          const t = parse(top);
          const u = parse(under);
          return { r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a) };
        };
        const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
          const f = (v: number) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const box = getComputedStyle(document.querySelector('[data-testid="app-grid-loading"] .app-grid-box')!).backgroundColor;
        const ghost = getComputedStyle(document.querySelector('[data-testid="app-grid-loading"] .app-grid-skel')!).backgroundColor;
        const bar = getComputedStyle(
          document.querySelector('[data-testid="app-grid-loading"] .app-grid-skel-bar')!,
          '::before',
        ).backgroundColor;
        // SPEC-design-system-v2-migration R2: the box sits on the flat page
        // ground (was translucent glass over the --bg-1 → --bg-2 gradient).
        // Composite it over the colour the page paints, read from <main>; the
        // gradient tokens are gone, and reading them as hex measured NaN.
        const groundRgb = parse(getComputedStyle(document.querySelector('main')!).backgroundColor);
        const pageRgb = `rgb(${groundRgb.r}, ${groundRgb.g}, ${groundRgb.b})`;
        const ratios: number[] = [];
        const boxRgb = over(box, pageRgb);
        const boxCss = `rgb(${boxRgb.r}, ${boxRgb.g}, ${boxRgb.b})`;
        for (const g of [ghost, bar]) ratios.push(contrast(lum(over(g, boxCss)), lum(boxRgb)));
        for (const r of ratios) if (!Number.isFinite(r)) throw new Error(`skeleton contrast: not a number (${ghost} / ${bar} on ${box})`);
        return Math.min(...ratios);
      });
      expect(ratio).toBeGreaterThanOrEqual(3);
      api.release();
    });
  }
});
