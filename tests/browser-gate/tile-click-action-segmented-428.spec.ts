import { test, expect } from './fixtures';
import { mockApi, makeStatusTiles } from './mockApi';

// #428 — Kare §8.1: the click action as ≥44px targets that fill the field at every
// width. SPEC-design-system-v2-migration R6 made it a radio group (DS §2.7.4: a
// choice with descriptions that is submitted with a form), so this measures the
// radio rows in a real browser: their geometry (jsdom has none), the keyboard
// model a radio group has (one Tab stop; arrows move and select), that choosing
// moves and resizes nothing (Caleb's control rule, spec §3.1), and the contrast
// of the selected row.

// Headless Chromium draws OVERLAY scrollbars, which take no width; a browser with
// classic scrollbars (QA's, #518) gives each 15px. Styling ::-webkit-scrollbar makes
// Chromium's scrollbars classic, and overflow-y:scroll reserves them; Playwright's
// default --hide-scrollbars suppresses all of that, so this file opts out of it.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });
const CLASSIC_SCROLLBARS =
  '::-webkit-scrollbar{width:15px;height:15px}::-webkit-scrollbar-thumb{background:#999}' +
  'html,[data-slot="form-dialog-body"]{overflow-y:scroll}';

async function openTileEditor(page: import('@playwright/test').Page, width: number, height: number, classicScrollbars = false) {
  const { services, categories } = makeStatusTiles(['UP']);
  await page.setViewportSize({ width, height });
  await mockApi(page, services as never, categories, 'admin');
  await page.goto('/');
  if (classicScrollbars) await page.addStyleTag({ content: CLASSIC_SCROLLBARS });
  await page.getByTestId('settings-gear').click();
  await page.getByTestId('gear-edit-dashboard').click();
  await page.getByTestId('tile-edit').first().click();
  await expect(page.getByRole('radiogroup', { name: 'Click action' })).toBeVisible();
  // The dialog puts focus on Title once it has opened.
  await expect(page.getByTestId('tile-field-title')).toBeFocused();
}

const OPTIONS = ['tile-click-action-new_tab', 'tile-click-action-same_tab', 'tile-click-action-iframe'];

for (const [label, w, h, classic] of [
  ['iPad 768', 768, 1024, false],
  ['phone 375', 375, 812, false],
  ['phone 375, classic scrollbars', 375, 812, true],
  ['smallest phone 320', 320, 640, false],
  ['smallest phone 320, classic scrollbars', 320, 640, true],
] as const) {
  test(`§8.1.3 — each option is a ≥44px row that fills the field, label on one line — ${label}`, async ({ page }) => {
    await openTileEditor(page, w, h, classic);
    const group = (await page.getByRole('radiogroup', { name: 'Click action' }).boundingBox())!;
    for (const id of OPTIONS) {
      const row = page.getByTestId(id);
      const b = (await row.boundingBox())!;
      expect(b.height, `${id} height ${b.height}`).toBeGreaterThanOrEqual(44);
      expect(Math.abs(b.width - group.width), `${id} fills the field`).toBeLessThanOrEqual(1);
      // The label never wraps or overflows (the description may wrap).
      const title = row.locator('[id$="-label"]');
      const t = await title.evaluate((el) => ({ lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)), over: el.scrollWidth > el.clientWidth }));
      expect(t, id).toEqual({ lines: 1, over: false });
    }
    // Nothing leaves the viewport sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
  });
}

test('AC-SG03 — one Tab stop, arrows select without saving, Space selects', async ({ page }) => {
  let patched = 0;
  await page.route('**/api/services/**', (route) => {
    if (route.request().method() === 'PATCH') patched += 1;
    return route.fallback();
  });
  await openTileEditor(page, 768, 1024);
  const checked = () =>
    page.locator('[data-slot="radio-group-item"][aria-checked="true"]').getAttribute('data-testid');
  await page.getByTestId(OPTIONS[0]).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId(OPTIONS[1])).toBeFocused();
  expect(await checked()).toBe(OPTIONS[1]);
  await page.keyboard.press('ArrowDown');
  expect(await checked()).toBe(OPTIONS[2]);
  await expect(page.getByTestId('tile-signin-switch')).toBeVisible();
  await page.keyboard.press('ArrowDown'); // wraps
  expect(await checked()).toBe(OPTIONS[0]);
  // One Tab stop: Tab leaves the group for the next field.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('tile-field-category')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId(OPTIONS[0])).toBeFocused();
  expect(patched, 'choosing must not PATCH — only Save does').toBe(0);
});

test('spec §3.1 — choosing an option moves and resizes nothing', async ({ page }) => {
  await openTileEditor(page, 768, 1024);
  const boxes = () =>
    Promise.all(OPTIONS.slice(0, 2).map(async (id) => (await page.getByTestId(id).boundingBox())!));
  const before = await boxes();
  await page.getByTestId(OPTIONS[1]).click();
  await expect(page.getByTestId(OPTIONS[1])).toHaveAttribute('aria-checked', 'true');
  expect(await boxes()).toEqual(before);
});

test('the selected row and its text pass contrast, in light and dark', async ({ page }) => {
  await openTileEditor(page, 768, 1024);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.evaluate(async (d) => {
      document.documentElement.classList.toggle('dark', d);
      // The rows fade their colours (--duration-fast): measure once settled.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => undefined)));
    }, scheme === 'dark');
    const r = await page.getByTestId(OPTIONS[0]).evaluate((row) => {
      const rgb = (c: string) => {
        const x = document.createElement('canvas').getContext('2d')!;
        x.fillStyle = c;
        x.fillRect(0, 0, 1, 1);
        const d = x.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2]];
      };
      const lum = ([r, g, b]: number[]) =>
        [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a: number[], b: number[]) => {
        const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
      };
      const bg = rgb(getComputedStyle(row).backgroundColor);
      const title = rgb(getComputedStyle(row.querySelector('[id$="-label"]')!).color);
      const desc = rgb(getComputedStyle(row.querySelector('[id$="-desc"]')!).color);
      // The selected fill against the dialog surface it sits on (1.4.11).
      const surface = rgb(getComputedStyle(row.closest('[data-slot="dialog-content"]')!).backgroundColor);
      return { title: ratio(title, bg), desc: ratio(desc, bg), ring: ratio(bg, surface) };
    });
    expect(r.title, `${scheme} label`).toBeGreaterThanOrEqual(4.5);
    expect(r.desc, `${scheme} description`).toBeGreaterThanOrEqual(4.5);
    expect(r.ring, `${scheme} selected fill on the dialog`).toBeGreaterThanOrEqual(3);
  }
});
