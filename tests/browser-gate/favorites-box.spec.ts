import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { enterArrange, makeBoxes, mockApi } from './mockApi';

// SPEC-favorites-recents — the Favorites box in a real browser (TC-008,
// TC-013). Kare's sign-off (#717 comment 21515) gave numbers; these measure
// them on the built app: 1.1 the title starts where every category title does
// (AC-013), 1.2 and #822 one ★ colour (AC-014), 1.3 the header is no taller
// (AC-015), 2.3 and 2.4 "Only you see this" (AC-017), and the layout rules:
// first box, half-row floor, full width on a phone, no sideways scroll
// (AC-004, AC-023).

type Opts = {
  width: number;
  density?: 'large' | 'compact' | 'list';
  role?: 'admin' | 'member';
  favorites?: number;
  longNames?: boolean;
  dark?: boolean;
};

async function setup(page: Page, o: Opts) {
  const name = (i: number) => (o.longNames ? `App ${i} ${'x'.repeat(40)}`.slice(0, 40) : `App ${i}`);
  const fx = makeBoxes([
    { width: 6, tools: Array.from({ length: 8 }, (_, i) => name(i + 1)) },
    { width: 6, tools: Array.from({ length: 4 }, (_, i) => name(i + 9)) },
    { width: 12, tools: Array.from({ length: 6 }, (_, i) => name(i + 13)) },
  ]);
  const n = o.favorites ?? 3;
  // Spread the stars over the boxes: every third app, then fill in order.
  const order = [...fx.services.filter((_, i) => i % 3 === 0), ...fx.services.filter((_, i) => i % 3 !== 0)];
  const starred = new Set(order.slice(0, n).map((s) => s.id));
  const services = fx.services.map((s) => ({ ...s, favorite: starred.has(s.id) }));
  await page.setViewportSize({ width: o.width, height: 900 });
  if (o.dark) await page.emulateMedia({ colorScheme: 'dark' });
  await mockApi(page, services, fx.categories, o.role ?? 'member', o.density ?? 'compact');
  await page.goto('/');
  await expect(page.getByTestId('favorites-box')).toBeVisible();
}

// The left edge of a heading's text (its first character), not its box.
const titleX = (page: Page, sel: string) =>
  page.locator(sel).first().evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getClientRects()[0].left;
  });
const FAV_TITLE = '[data-testid="favorites-box-title"]';
const CAT_TITLE = '[data-box-id="cat-1"] [data-testid="box-title"]';

test.describe('the title ★ takes the chevron slot (Kare 1.1, AC-013)', () => {
  for (const touch of [false, true]) {
    test.describe(touch ? 'coarse pointer' : 'fine pointer', () => {
      test.use({ hasTouch: touch });
      for (const density of ['compact', 'large'] as const) {
        for (const width of [390, 1440]) {
          const side = touch || density === 'large' ? 44 : 24;
          test(`${density} at ${width}px: ★ slot ${side}×${side}, "Favorites" at a category title's x`, async ({ page }) => {
            await setup(page, { width, density });
            const slot = (await page.getByTestId('favorites-box-star').boundingBox())!;
            expect(Math.round(slot.width)).toBe(side);
            expect(Math.round(slot.height)).toBe(side);
            // Category box 1 sits in the same column as Favorites: below it on
            // a phone, beside it in the row's other half at 1440. Measure from
            // each box's own left edge.
            const rel = async (title: string, box: string) =>
              (await titleX(page, title)) - (await page.locator(box).first().boundingBox())!.x;
            const fav = await rel(FAV_TITLE, '[data-testid="favorites-box"]');
            const cat = await rel(CAT_TITLE, '[data-box-id="cat-1"]');
            expect(Math.abs(fav - cat)).toBeLessThanOrEqual(0.5);
            await expect(page.getByRole('heading', { level: 2, name: 'Favorites', exact: true })).toBeVisible();
          });
        }
      }
    });
  }
});

test.describe('one star, one colour (Kare 1.2, #822, AC-014)', () => {
  for (const dark of [false, true]) {
    test(`${dark ? 'dark' : 'light'}: the box ★ and the tile ★ paint the same colour`, async ({ page }) => {
      await setup(page, { width: 1440, dark });
      const colour = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).color);
      const box = await colour('[data-testid="favorites-box-star"]');
      const tile = await colour('[data-box-id="cat-1"] [data-testid="tile-favorite-indicator"]');
      expect(box).toBe(tile);
      // R5 — both read --warning-text, one rule for both modes.
      const token = (n: string) =>
        page.evaluate((v) => {
          const el = document.createElement('i');
          el.style.color = `var(${v})`;
          document.body.append(el);
          const c = getComputedStyle(el).color;
          el.remove();
          return c;
        }, n);
      expect(box).toBe(await token('--warning-text'));
      // The glyph paints with it.
      const fill = await page
        .locator('[data-testid="favorites-box-star"] path')
        .evaluate((el) => getComputedStyle(el).fill);
      expect(fill).toBe(box);
    });
  }
});

test.describe('the header (Kare 1.3, 1.4, AC-015)', () => {
  for (const density of ['compact', 'large', 'list'] as const) {
    test(`${density}: an 18×18 glyph; the Favorites header is a category header's height`, async ({ page }) => {
      await setup(page, { width: 1440, density });
      const glyph = (await page.locator('[data-testid="favorites-box-star"] svg').boundingBox())!;
      expect(Math.round(glyph.width)).toBe(18);
      expect(Math.round(glyph.height)).toBe(18);
      const h = (sel: string) => page.locator(`${sel} .app-grid-box-header`).first().evaluate((el) => el.getBoundingClientRect().height);
      expect(Math.abs((await h('[data-testid="favorites-box"]')) - (await h('[data-box-id="cat-1"]')))).toBeLessThanOrEqual(0.5);
    });
  }

  test('the ★ is not a control: a press there reaches nothing on it', async ({ page }) => {
    await setup(page, { width: 1440 });
    const star = page.getByTestId('favorites-box-star');
    const s = await star.evaluate((el) => ({ pe: getComputedStyle(el).pointerEvents, cursor: getComputedStyle(el).cursor }));
    expect(s).toEqual({ pe: 'none', cursor: 'default' });
    const b = (await star.boundingBox())!;
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid="favorites-box-star"]') ?? null,
      [b.x + b.width / 2, b.y + b.height / 2],
    );
    expect(hit).toBeNull();
  });
});

test.describe('"Only you see this" (Kare 2.1-2.4, AC-016, AC-017)', () => {
  for (const touch of [false, true]) {
    test.describe(touch ? 'coarse pointer' : 'fine pointer', () => {
      test.use({ hasTouch: touch });
      for (const width of [390, 1440]) {
        for (const dark of [false, true]) {
          test(`${width}px, ${dark ? 'dark' : 'light'}: starts at the title's x, 4px under the title row`, async ({ page }) => {
            await setup(page, { width, role: 'admin', dark });
            await enterArrange(page);
            const line = page.getByTestId('favorites-only-you');
            await expect(line).toHaveText('Only you see this');
            const textX = await line.evaluate((el) => {
              const r = document.createRange();
              r.selectNodeContents(el);
              return r.getClientRects()[0].left;
            });
            expect(Math.abs(textX - (await titleX(page, FAV_TITLE)))).toBeLessThanOrEqual(0.5);
            const gap = await page.getByTestId('favorites-box').evaluate((box) => {
              const header = box.querySelector('.app-grid-box-header')!.getBoundingClientRect();
              const p = box.querySelector('[data-testid="favorites-only-you"]')!.getBoundingClientRect();
              return p.top - header.bottom;
            });
            expect(Math.abs(gap - 4)).toBeLessThanOrEqual(0.5);
            const type = await line.evaluate((el) => {
              const c = getComputedStyle(el);
              return { size: c.fontSize, lh: c.lineHeight, weight: c.fontWeight, color: c.color };
            });
            expect(type.size).toBe('14px');
            expect(type.lh).toBe('20px');
            expect(type.weight).toBe('400');
            if (!dark) expect(type.color).toBe('rgb(71, 85, 105)');
            // One line, no wrap, at either width.
            expect(Math.round((await line.boundingBox())!.height)).toBe(20);
          });
        }
      }
    });
  }

  test('a member arranging gets no line', async ({ page }) => {
    await setup(page, { width: 1440, role: 'member' });
    await enterArrange(page);
    await expect(page.getByTestId('favorites-only-you')).toHaveCount(0);
  });
});

test.describe('layout (AC-004, AC-023)', () => {
  test('first box; half the row as its floor at 1440; full width at 390', async ({ page }) => {
    await setup(page, { width: 1440, favorites: 1 });
    const first = await page.locator('[data-testid="app-grid"] > *').first().getAttribute('data-testid');
    expect(first).toBe('favorites-box');
    const grid = (await page.getByTestId('app-grid').boundingBox())!;
    const fav = (await page.getByTestId('favorites-box').boundingBox())!;
    // One favorite: it stays at its half-row floor and shares the row.
    expect(fav.width).toBeGreaterThan(grid.width * 0.45);
    expect(fav.width).toBeLessThan(grid.width * 0.55);
    const next = (await page.locator('[data-box-id="cat-1"]').boundingBox())!;
    expect(Math.abs(next.y - fav.y)).toBeLessThanOrEqual(1);

    await page.setViewportSize({ width: 390, height: 900 });
    const phone = (await page.getByTestId('favorites-box').boundingBox())!;
    const phoneGrid = (await page.getByTestId('app-grid').boundingBox())!;
    expect(Math.abs(phone.width - phoneGrid.width)).toBeLessThanOrEqual(1);
  });

  for (const width of [390, 1024, 1280, 1440, 1920]) {
    for (const favorites of [1, 4, 12]) {
      test(`no sideways scroll at ${width}px with ${favorites} favorites and 40-character names`, async ({ page }) => {
        await setup(page, { width, favorites, longNames: true });
        await expect(page.locator('[data-testid="favorites-box"] .app-grid-tool-wrap')).toHaveCount(favorites);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(over).toBeLessThanOrEqual(0);
      });
    }
  }
});
