import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { installRgba } from './colour';
import { mockApi } from './mockApi';
import { keyboardMoveBox } from './keyboardDrag';
import { chooseFromGearMenu } from './menus';

// Design system colours compute as oklch(): read them with window.__rgba (colour.ts).
test.beforeEach(async ({ page }) => installRgba(page));

// SPEC-group-header-collapse (#718) in a real browser: the box header's count
// pill, status bar, "N down" badge and chevron. jsdom has no layout, colour or
// real persistence round trip, so this gate owns:
//   AC-011  collapse, reload, still collapsed; per user
//   AC-014  the width selector, box drag and the ★/pencil with a collapsed box
//           in the saved set (the unchanged gates run with an empty set)
//   AC-015  one line for the metadata at every density, 390 and 1440, view and
//           admin arrange mode, never into the edit controls, no sideways scroll
//   AC-017  pill and badge text 4.5:1, bar bands 3:1, light and dark
//   §3.4    the chevron's hit area, and a folded box is its header row only

const base = {
  description: '',
  icon: '',
  favorite: false,
  iconLight: false,
  iconDark: false,
};
let n = 0;
const app = (categoryId: string, status: string, name?: string) => {
  n += 1;
  return { ...base, id: `svc-${n}`, slug: `svc-${n}`, name: name ?? `App ${n}`, url: `https://a${n}.test`, status, categoryId };
};

// A long title beside every kind of status, a one-app box, a quarter box and an
// empty box: the header's worst cases.
const CATEGORIES = [
  { id: 'cat-1', name: 'Media and home automation services', sortIndex: 0, gridWidth: 6 },
  { id: 'cat-2', name: 'Games', sortIndex: 1, gridWidth: 6 },
  { id: 'cat-3', name: 'Tools', sortIndex: 2, gridWidth: 3 },
  { id: 'cat-4', name: 'Empty', sortIndex: 3, gridWidth: 3 },
];
const SERVICES = [
  app('cat-1', 'UP', 'Plex'),
  app('cat-1', 'UP'),
  app('cat-1', 'DOWN'),
  app('cat-1', 'DEGRADED'),
  app('cat-1', 'UNKNOWN'),
  app('cat-1', 'NOT_MONITORED'),
  app('cat-2', 'UP', 'Steam'),
  app('cat-3', 'NOT_MONITORED'),
  app('cat-3', 'UNKNOWN'),
];

// The server's collapse sets, per user, with the real contract: GET returns the
// set, PUT replaces it and answers 204 with no body.
type Server = {
  sets: Record<string, string[]>;
  puts: string[][];
  user: string;
  getFails: boolean;
  getDelayMs: number;
  lateRepliesSent: number;
};

async function setup(
  page: Page,
  opts: { width?: number; density?: 'large' | 'compact' | 'list'; role?: 'member' | 'admin'; sets?: Record<string, string[]> } = {},
): Promise<Server> {
  const server: Server = { sets: { u1: [], u2: [], ...opts.sets }, puts: [], user: 'u1', getFails: false, getDelayMs: 0, lateRepliesSent: 0 };
  await page.setViewportSize({ width: opts.width ?? 1440, height: 900 });
  await mockApi(page, SERVICES, CATEGORIES, opts.role ?? 'member', opts.density ?? 'large');
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: { id: server.user, email: `${server.user}@ohana.test`, role: opts.role ?? 'member', themePref: 'system', showHealthBar: false },
    }),
  );
  await page.route('**/api/me/collapsed-categories', async (route) => {
    const req = route.request();
    if (req.method() === 'PUT') {
      const ids = (req.postDataJSON() as { collapsed: string[] }).collapsed;
      server.puts.push(ids);
      server.sets[server.user] = ids.filter((id) => CATEGORIES.some((c) => c.id === id));
      return route.fulfill({ status: 204, body: '' });
    }
    if (server.getFails) return route.fulfill({ status: 500, body: '' });
    if (server.getDelayMs) {
      // Past the grid's 3 s wait: the reply lands late, with the real set.
      await new Promise((r) => setTimeout(r, server.getDelayMs));
      server.lateRepliesSent += 1;
    }
    return route.fulfill({ json: { collapsed: server.sets[server.user] ?? [] } });
  });
  return server;
}

const box = (page: Page, id: string) => page.locator(`[data-box-id="${id}"]`);

async function enterArrange(page: Page) {
  await chooseFromGearMenu(page, 'gear-edit-dashboard');
  await page.getByTestId('tile-favorite').first().waitFor({ state: 'visible' });
}

test.describe('saved per user (AC-011)', () => {
  test('collapse, reload, still collapsed; the second user stays expanded', async ({ page }) => {
    const server = await setup(page);
    await page.goto('/');
    const chevron = box(page, 'cat-2').getByRole('button', { name: 'Games apps' });
    await expect(chevron).toHaveAttribute('aria-expanded', 'true');
    await chevron.click();
    await expect(chevron).toHaveAttribute('aria-expanded', 'false');
    await expect(box(page, 'cat-2').getByTestId('box-tools')).toHaveCount(0);
    await expect.poll(() => server.puts).toEqual([['cat-2']]);

    await page.reload();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await expect(box(page, 'cat-2').getByRole('button', { name: 'Games apps' })).toHaveAttribute('aria-expanded', 'false');
    await expect(box(page, 'cat-2').getByTestId('box-tools')).toHaveCount(0);
    await expect(box(page, 'cat-1').getByTestId('box-tools')).toHaveCount(1);

    // User B on the same device: their own (empty) set.
    server.user = 'u2';
    await page.reload();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await expect(box(page, 'cat-2').getByRole('button', { name: 'Games apps' })).toHaveAttribute('aria-expanded', 'true');
    await expect(box(page, 'cat-2').getByTestId('box-tools')).toHaveCount(1);
    expect(server.sets.u1).toEqual(['cat-2']);
    expect(server.puts).toHaveLength(1);
  });

  // §3.5 (Caleb, 2026-11-25): a failed GET leaves the saved set unknown, so
  // folds that mount are not saved and the server's set is never overwritten.
  test('after a failed GET, a fold shows but is not saved; the next load restores the saved set', async ({ page }) => {
    const server = await setup(page, { sets: { u1: ['cat-1'] } });
    server.getFails = true;
    await page.goto('/');
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await expect(box(page, 'cat-1').getByTestId('box-tools')).toHaveCount(1);
    const games = box(page, 'cat-2').getByRole('button', { name: 'Games apps' });
    await games.click();
    await expect(games).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('tile-toast')).toHaveText(
      "Couldn't load your saved groups, so folds won't be saved this time.",
    );
    // Once it has gone, more toggles never bring it back this visit.
    await expect(page.getByTestId('tile-toast')).toHaveCount(0, { timeout: 6000 });
    await games.click();
    await expect(games).toHaveAttribute('aria-expanded', 'true');
    await games.click();
    await expect(games).toHaveAttribute('aria-expanded', 'false');
    // The toast would come in the same render as this announcement, which
    // carries the notice only when the notice shows.
    await expect(page.getByTestId('app-grid-announce')).toHaveText('Games collapsed. 1 app: 1 up.');
    await expect(page.getByTestId('tile-toast')).toHaveCount(0);

    server.getFails = false;
    await page.reload();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await expect(box(page, 'cat-1').getByTestId('box-tools')).toHaveCount(0);
    await expect(box(page, 'cat-2').getByTestId('box-tools')).toHaveCount(1);
    expect(server.puts).toEqual([]);
    expect(server.sets.u1).toEqual(['cat-1']);
  });

  test('after a GET past 3 s, its late reply does not turn saving back on', async ({ page }) => {
    const server = await setup(page, { sets: { u1: ['cat-1'] } });
    server.getDelayMs = 4000;
    await page.goto('/');
    await expect(page.getByTestId('app-grid')).toBeVisible({ timeout: 6000 });
    await expect(box(page, 'cat-1').getByTestId('box-tools')).toHaveCount(1);
    await expect.poll(() => server.lateRepliesSent, { timeout: 6000 }).toBe(1);
    await page.waitForTimeout(300);
    const games = box(page, 'cat-2').getByRole('button', { name: 'Games apps' });
    await games.click();
    await expect(games).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('tile-toast')).toHaveText(
      "Couldn't load your saved groups, so folds won't be saved this time.",
    );
    // The late set is not applied either: Media stays open.
    await expect(box(page, 'cat-1').getByTestId('box-tools')).toHaveCount(1);

    // A reload is the real check that nothing went out: by then any PUT has
    // landed, and the saved set must still be the one from before.
    server.getDelayMs = 0;
    await page.reload();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await expect(box(page, 'cat-1').getByTestId('box-tools')).toHaveCount(0);
    await expect(box(page, 'cat-2').getByTestId('box-tools')).toHaveCount(1);
    expect(server.puts).toEqual([]);
    expect(server.sets.u1).toEqual(['cat-1']);
  });
});

test.describe('the folded box (§3.4, AC-007)', () => {
  for (const density of ['large', 'compact', 'list'] as const) {
    test(`at ${density}: header row only, same width, header height unchanged, neighbours stay put`, async ({ page }) => {
      await setup(page, { density });
      await page.goto('/');
      await expect(page.getByTestId('app-grid')).toBeVisible();
      const geo = () =>
        page.evaluate(() =>
          Array.from(document.querySelectorAll('[data-testid="app-grid"] > .app-grid-box')).map((b) => {
            const r = b.getBoundingClientRect();
            const h = b.querySelector('.app-grid-box-header')!.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height, header: h.height };
          }),
        );
      const before = await geo();
      await box(page, 'cat-1').getByTestId('box-chevron').click();
      await page.waitForTimeout(50);
      const after = await geo();
      // Same width, same place; only its height shrinks, to header + padding.
      expect(Math.abs(after[0].w - before[0].w)).toBeLessThanOrEqual(1);
      expect(Math.abs(after[0].x - before[0].x)).toBeLessThanOrEqual(1);
      expect(Math.abs(after[0].header - before[0].header)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(after[0].h - (after[0].header + 32))).toBeLessThanOrEqual(1);
      // Its row-mate keeps its x and width.
      expect(Math.abs(after[1].x - before[1].x)).toBeLessThanOrEqual(1);
      expect(Math.abs(after[1].w - before[1].w)).toBeLessThanOrEqual(1);
      // SPEC-box-layout-fill §3.14 (D-15) — the header row is arrange height
      // in both modes, 32px (44px on a coarse pointer): the chevron, pill and
      // badge add nothing to it (so the skeleton's header-only box matches).
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      expect(Math.abs(after[0].header - (coarse ? 44 : 32))).toBeLessThanOrEqual(0.5);
    });
  }

  // The gate's project has touch on, which is `pointer: coarse`: 44×44 at every
  // density there. A mouse-only context gets 24×24 at Compact and List.
  for (const touch of [false, true]) {
    test.describe(touch ? 'touch' : 'mouse', () => {
      test.use({ hasTouch: touch });
      for (const density of ['large', 'compact', 'list'] as const) {
        const side = touch || density === 'large' ? 44 : 24;
        test(`the chevron hit area at ${density} is ${side}×${side} and nothing covers it`, async ({ page }) => {
          await setup(page, { density });
          await page.goto('/');
          const c = box(page, 'cat-2').getByTestId('box-chevron');
          await expect(c).toBeVisible();
          const b = (await c.boundingBox())!;
          expect(Math.round(b.width)).toBe(side);
          expect(Math.round(b.height)).toBe(side);
          // Corners 3px in (the button's own 8px radius rounds off the very
          // corner), plus the centre: every one hits the chevron.
          const misses = await c.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const pts = [
              [r.left + 3, r.top + 3],
              [r.right - 3, r.top + 3],
              [r.left + 3, r.bottom - 3],
              [r.right - 3, r.bottom - 3],
              [r.left + r.width / 2, r.top + r.height / 2],
            ];
            return pts
              .filter(([x, y]) => !el.contains(document.elementFromPoint(x, y)))
              .map(([x, y]) => `${x},${y}: ${document.elementFromPoint(x, y)?.className}`);
          });
          expect(misses).toEqual([]);
        });
      }
    });
  }
});

test.describe('header fits (AC-015)', () => {
  for (const density of ['large', 'compact', 'list'] as const) {
    for (const width of [390, 1440]) {
      for (const mode of ['view', 'arrange'] as const) {
        test(`${density} at ${width}px, ${mode}: title, count and status badge on one line, clear of the edit controls`, async ({
          page,
        }) => {
          await setup(page, { density, width, role: mode === 'arrange' ? 'admin' : 'member' });
          await page.goto('/');
          await expect(page.getByTestId('app-grid')).toBeVisible();
          if (mode === 'arrange') {
            await enterArrange(page);
            // SPEC-edit-mode-controls §4.1 — the edit controls are one `⋯` button.
            await expect(page.getByTestId('box-menu').first()).toBeVisible();
          }
          const report = await page.evaluate(() => {
            const out: string[] = [];
            const boxes = Array.from(document.querySelectorAll('[data-testid="app-grid"] > .app-grid-box'));
            for (const b of boxes) {
              const id = b.getAttribute('data-box-id');
              // R5 (U-2): the count and the status are registry badges; the bar went.
              const meta = ['.app-grid-box-chevron', '.app-grid-box-title', '.app-grid-box-count', '.app-grid-box-status']
                .map((s) => b.querySelector(s))
                .filter((e): e is Element => !!e)
                .map((e) => ({ cls: e.className, r: e.getBoundingClientRect() }));
              const mid = (r: DOMRect) => r.top + r.height / 2;
              // SPEC-box-layout-fill §3.14 (D-16) — below 280px box width the
              // count and status go to a second line, at the title's x.
              const narrow = b.getBoundingClientRect().width < 280;
              const isChip = (cls: string) => /app-grid-box-(count|status)/.test(cls);
              const line1 = narrow ? meta.filter((m) => !isChip(m.cls)) : meta;
              const m0 = mid(line1[0].r);
              for (const m of line1) {
                if (Math.abs(mid(m.r) - m0) > 1.5) out.push(`${id}: ${m.cls} is not on the title's line`);
              }
              for (const m of meta) if (m.r.width <= 0) out.push(`${id}: ${m.cls} has no width`);
              if (narrow) {
                const title = meta.find((m) => /app-grid-box-title/.test(m.cls))!.r;
                const chips = meta.filter((m) => isChip(m.cls));
                for (const c of chips) {
                  if (c.r.top < title.bottom - 1) out.push(`${id}: ${c.cls} is not on the second line`);
                }
                if (chips[0] && Math.abs(chips[0].r.left - title.left) > 1) out.push(`${id}: the chips don't start at the title's x`);
              }
              // In order, left to right, without overlapping each other (each line).
              for (const line of narrow ? [line1, meta.filter((m) => isChip(m.cls))] : [meta]) {
                for (let i = 1; i < line.length; i++) {
                  if (line[i].r.left < line[i - 1].r.right - 0.5) out.push(`${id}: ${line[i].cls} overlaps ${line[i - 1].cls}`);
                }
              }
              const box = b.getBoundingClientRect();
              const badge = b.querySelector('.app-grid-box-status');
              if (badge) {
                const r = badge.getBoundingClientRect();
                if (r.right > box.right - 16 + 0.5) out.push(`${id}: status badge runs past the box padding`);
                if (badge.closest('button')) out.push(`${id}: status badge is inside a button`);
              }
              const controls = ['[data-testid="box-menu"]']
                .map((s) => b.querySelector(s))
                .filter((e): e is Element => !!e)
                .map((e) => e.getBoundingClientRect());
              for (const c of controls) {
                for (const m of meta) {
                  const r = m.r;
                  const overlap = r.left < c.right && c.left < r.right && r.top < c.bottom && c.top < r.bottom;
                  if (overlap) out.push(`${id}: ${m.cls} overlaps an edit control`);
                }
              }
            }
            const doc = document.documentElement;
            if (doc.scrollWidth > doc.clientWidth) out.push(`page scrolls sideways (${doc.scrollWidth} > ${doc.clientWidth})`);
            return { out, boxes: boxes.length };
          });
          expect(report.boxes).toBe(4);
          expect(report.out).toEqual([]);
          if (mode === 'arrange') await expect(page.getByTestId('box-chevron')).toHaveCount(0);
          else await expect(page.getByTestId('box-chevron')).toHaveCount(4);
        });
      }
    }
  }
});

test.describe('arrange mode with a collapsed box in the saved set (AC-013, AC-014)', () => {
  for (const density of ['large', 'compact', 'list'] as const) {
    test(`${density}: the folded box opens, its ★ and pencil each answer at their centre, and nothing is saved`, async ({
      page,
    }) => {
      const server = await setup(page, { density, role: 'admin', sets: { u1: ['cat-1', 'cat-2'] } });
      await page.goto('/');
      await expect(box(page, 'cat-1').getByTestId('box-tools')).toHaveCount(0);
      await enterArrange(page);
      await expect(box(page, 'cat-1').getByTestId('box-tools')).toHaveCount(1);
      await expect(page.getByTestId('box-chevron')).toHaveCount(0);
      const plex = page.locator('.app-grid-tool-wrap', { hasText: 'Plex' });
      for (const id of ['tile-favorite', 'tile-edit']) {
        const ok = await plex.getByTestId(id).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        });
        expect(ok, `${id} is covered`).toBe(true);
        // The full 44px rule at Large is the #513 gate's; here, WCAG 2.5.8.
        const b = (await plex.getByTestId(id).boundingBox())!;
        expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(24);
      }
      // The box grip on a formerly folded box is there, nothing covers it, and
      // a keyboard drag still moves the box. The order PUT answers 204 as the
      // server does; the catch-all's 200 would read as a failure and roll the
      // move back. The drag was taken out after it flaked under load (QA on
      // #746); keyboardMoveBox fixed the cause (#747).
      const grip = box(page, 'cat-1').getByTestId('box-drag-handle');
      const gripHit = await grip.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      });
      expect(gripHit, 'the box grip is covered').toBe(true);
      let order: string[] | null = null;
      await page.route('**/api/categories/order', (route) => {
        order = (route.request().postDataJSON() as { order: string[] }).order;
        return route.fulfill({ status: 204, body: '' });
      });
      await keyboardMoveBox(page, grip, 'cat-1');
      await expect
        .poll(async () => (await page.getByTestId('box-title').allTextContents())[0])
        .not.toBe('Media and home automation services');
      await expect.poll(() => order?.[0]).not.toBe('cat-1');
      await expect(page.getByTestId('app-grid-announce')).toContainText('moved to position');
      // The width (in the box menu, SPEC-edit-mode-controls) still works on the
      // formerly folded box.
      await box(page, 'cat-1').getByTestId('box-menu').click();
      await page.getByTestId('across-btn-0').click();
      await expect(page.getByTestId('app-grid-announce')).toHaveText(/is now set to Auto\./);
      // Leaving the mode brings the saved state back; nothing was PUT.
      await chooseFromGearMenu(page, 'gear-edit-dashboard');
      await expect(box(page, 'cat-1').getByTestId('box-tools')).toHaveCount(0);
      await expect(box(page, 'cat-2').getByTestId('box-tools')).toHaveCount(0);
      expect(server.puts).toEqual([]);
    });
  }
});

test.describe('contrast (AC-017)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`count and status badge text keep 4.5:1 on their own fills, in ${scheme} mode`, async ({ page }) => {
      await setup(page);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/');
      await expect(page.getByTestId('app-grid')).toBeVisible();
      await expect(page.locator('html')).toHaveClass(scheme === 'dark' ? /dark/ : /^(?!.*dark).*$/);
      const r = await page.evaluate(() => {
        type C = { r: number; g: number; b: number; a: number };
        const parse = (c: string): C => {
          const m = (window as unknown as { __rgba: (c: string) => number[] }).__rgba(c);
          return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 };
        };
        const over = (top: C, under: C): C => ({
          r: top.r * top.a + under.r * (1 - top.a),
          g: top.g * top.a + under.g * (1 - top.a),
          b: top.b * top.a + under.b * (1 - top.a),
          a: 1,
        });
        const lum = ({ r, g, b }: C) => {
          const f = (v: number) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const contrast = (a: C, b: C) => {
          const [x, y] = [lum(a), lum(b)];
          return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        };
        const root = getComputedStyle(document.documentElement);
        const boxEl = document.querySelector('[data-box-id="cat-1"]')!;
        const boxBg = parse(getComputedStyle(boxEl).backgroundColor);
        const pill = boxEl.querySelector('.app-grid-box-count')!;
        const badge = boxEl.querySelector('.app-grid-box-status')!;
        const res: Record<string, number> = {};
        // The box sits on the page ground. SPEC-design-system-v2-migration R2:
        // the ground is the flat --background (was a --bg-1 → --bg-2 gradient
        // under translucent glass) and the box is a solid card.
        for (const v of ['--background']) {
          const box = over(boxBg, parse(root.getPropertyValue(v).trim()));
          for (const [name, el] of [
            ['pill', pill],
            ['badge', badge],
          ] as const) {
            const cs = getComputedStyle(el);
            const bg = over(parse(cs.backgroundColor), box);
            const ratio = contrast(over(parse(cs.color), bg), bg);
            res[name] = Math.min(res[name] ?? 99, ratio);
          }
        }
        return res;
      });
      // R5 (U-2): the bar went with the "N down" pill; the status badge is one
      // registry badge whose text sits on its own fill.
      expect(Object.keys(r)).toEqual(['pill', 'badge']);
      expect(r.pill, JSON.stringify(r)).toBeGreaterThanOrEqual(4.5);
      expect(r.badge, JSON.stringify(r)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
