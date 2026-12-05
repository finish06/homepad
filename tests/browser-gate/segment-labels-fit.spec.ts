import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { mockApi, makeStatusTiles } from './mockApi';
import { mockServerSettings } from './serverSettingsMocks';
import { mockAdminAccounts } from './kidMocks';
import { INFO_ON, mockWidgets } from './widgetMocks';
import { chooseFromAccountMenu, chooseFromGearMenu } from './menus';

// 18.15.0 regression (after the design-system v2 rounds): at 390px the Tile
// density segment cut "Compact" to "Compac". Every segmented control and
// radio group migrated in R4–R10 must show each label whole on narrow phones
// and at 200% zoom, light and dark:
//   - no item, and no text inside an item, is wider than its own box
//     (scrollWidth <= clientWidth), and each label stays on one line;
//   - each label keeps its item's padding (it sits in the content box);
//   - the text is never shrunk below the design system's 14px (`text-sm`);
//   - every group fits inside its container and the viewport, and the page
//     never scrolls sideways. Where a row of items can't fit, the group wraps
//     (#883), and the test below checks the wrap happens and moves nothing.

const ITEMS = '[data-slot="segment-item"], [data-slot="radio-group-item"]';
const GROUPS = '[data-slot="segment"], [data-slot="radio-group"]';

async function setScheme(page: Page, width: number, scheme: 'light' | 'dark') {
  await page.setViewportSize({ width, height: 800 });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  // Seed the stored theme once, before the first load only, so a later
  // choice in the account menu is never overwritten. Storage can throw (an
  // opaque-origin frame): then there is nothing to seed. The flag is set only
  // after the theme is written, so a failed write is retried on the next load.
  await page.addInitScript((s) => {
    try {
      if (!sessionStorage.getItem('seeded-theme')) {
        localStorage.setItem('homepad.theme', s);
        sessionStorage.setItem('seeded-theme', '1');
      }
    } catch {
      /* no storage in this frame */
    }
  }, scheme);
}

const isDark = (page: Page) => page.evaluate(() => document.documentElement.classList.contains('dark'));

async function expectScheme(page: Page, scheme: 'light' | 'dark') {
  await expect.poll(() => isDark(page)).toBe(scheme === 'dark');
}

// The widget mocks' account saved "light", which wins over the device; pick
// the scheme from the account menu as a person would.
async function chooseScheme(page: Page, scheme: 'light' | 'dark') {
  if ((await isDark(page)) !== (scheme === 'dark')) {
    await page.getByTestId('user-menu-trigger').click();
    await page.getByTestId(`theme-${scheme}`).click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('user-menu')).toBeHidden();
  }
  await expectScheme(page, scheme);
}

async function expectLabelsFit(scope: Locator, what: string) {
  const items = scope.locator(ITEMS);
  const n = await items.count();
  expect(n, `${what}: no segment or radio items found`).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const item = items.nth(i);
    await item.scrollIntoViewIfNeeded();
    const r = await item.evaluate((el) => {
      const cs = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const inner = {
        left: box.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft),
        right: box.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight),
      };
      // The label: the first visible element that holds text itself (a
      // segment's word; a radio row's title, not its wrapping description; a
      // ReactNode label's own element, such as <strong>).
      const ownText = (e: Element) => [...e.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim());
      const label = [...el.querySelectorAll<HTMLElement>('*')].find((x) => !x.closest('[aria-hidden="true"]') && ownText(x));
      const texts = [el, ...el.querySelectorAll<HTMLElement>('*')]
        .filter((e) => e === el || [...e.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim()))
        .map((e) => ({
          text: (e.textContent ?? '').trim(),
          scroll: e.scrollWidth,
          client: e.clientWidth,
          vscroll: e.scrollHeight,
          vclient: e.clientHeight,
          font: parseFloat(getComputedStyle(e).fontSize),
        }));
      if (!label) return { label: null, texts };
      const l = label.getBoundingClientRect();
      // Lines the label's text is laid out on: one rect top per line.
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = new Set([...range.getClientRects()].map((q) => Math.round(q.top))).size;
      return {
        label: { text: label.textContent!.trim(), inLeft: l.left >= inner.left - 0.5, inRight: l.right <= inner.right + 0.5, lines },
        texts,
      };
    });
    expect(r.label, `${what}: item ${i + 1} has no visible label span`).not.toBeNull();
    const label = r.label!;
    expect([label.inLeft, label.inRight], `${what}: "${label.text}" runs into the item's padding`).toEqual([true, true]);
    expect(label.lines, `${what}: "${label.text}" wraps onto ${label.lines} lines`).toBe(1);
    for (const t of r.texts) {
      expect(t.scroll, `${what}: "${t.text}" overflows its box (${t.scroll} > ${t.client})`).toBeLessThanOrEqual(t.client);
      // Nothing is cut at the bottom by a fixed height (a wrapping description
      // in an auto-height box grows, so it passes).
      expect(t.vscroll, `${what}: "${t.text}" is cut vertically (${t.vscroll} > ${t.vclient})`).toBeLessThanOrEqual(t.vclient);
      expect(t.font, `${what}: "${t.text}" is under 14px`).toBeGreaterThanOrEqual(14);
    }
  }
  // An item can't shrink below its label, so every group must fit too: inside
  // the element that holds it and inside the viewport (#884 review).
  const groups = await scope.evaluate((el, sel) => {
    const all = [...(el.matches(sel) ? [el] : []), ...el.querySelectorAll<HTMLElement>(sel)];
    return all.map((g) => {
      const b = g.getBoundingClientRect();
      const p = g.parentElement!.getBoundingClientRect();
      return { left: b.left, right: b.right, parentLeft: p.left, parentRight: p.right, viewport: document.documentElement.clientWidth };
    });
  }, GROUPS);
  expect(groups.length, `${what}: no segment or radio group found`).toBeGreaterThan(0);
  for (const [i, g] of groups.entries()) {
    const which = `${what} (group ${i + 1})`;
    expect(g.left, `${which}: starts outside its container`).toBeGreaterThanOrEqual(g.parentLeft - 0.5);
    expect(g.right, `${which}: runs past its container`).toBeLessThanOrEqual(g.parentRight + 0.5);
    expect(g.left, `${which}: starts off-screen`).toBeGreaterThanOrEqual(-0.5);
    expect(g.right, `${which}: runs past the viewport`).toBeLessThanOrEqual(g.viewport + 0.5);
  }
  // The page as a whole, with a pixel for rounding.
  const page = await scope.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(page.scroll, `the page scrolls sideways (${page.scroll} > ${page.client}, checked with ${what} open)`).toBeLessThanOrEqual(page.client + 1);
}

// 320, 360 and 390px phones, and 200% zoom. What browser zoom changes for
// layout is the CSS width: an iPad (768) at 200% lays out at 384 CSS px, a
// 1280px window at 640, so those widths are what emulate it here. The device
// scale factor of 2 only matches the pixel density, so text rasterises as it
// would zoomed; layout does not depend on it. 320 CSS px is the WCAG reflow
// floor (1.4.10), so nothing narrower is held to this.
const SIZES = [
  { name: '320px', width: 320, scale: 1 },
  { name: '360px', width: 360, scale: 1 },
  { name: '390px', width: 390, scale: 1 },
  { name: '768px at 200% zoom', width: 384, scale: 2 },
  { name: '1280px at 200% zoom', width: 640, scale: 2 },
] as const;

for (const { name, width, scale } of SIZES) {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(`segment and radio labels fit — ${name} ${scheme}`, () => {
      test.use({ deviceScaleFactor: scale });

      test('My settings: Tile density', async ({ page }) => {
        await setScheme(page, width, scheme);
        await mockWidgets(page, { info: INFO_ON, hiddenWidgets: [] });
        await page.goto('/');
        await expect(page.getByTestId('tool-link').first()).toBeVisible();
        await chooseScheme(page, scheme);
        await chooseFromAccountMenu(page, 'menu-my-settings');
        await expect(page.getByTestId('settings-personal')).toBeVisible();
        await expectLabelsFit(page.getByTestId('density-toggle'), 'Tile density');
      });

      test('Admin Panel → Widgets: Time and Units', async ({ page }) => {
        await setScheme(page, width, scheme);
        await mockWidgets(page, { role: 'admin', info: INFO_ON, hiddenWidgets: [] });
        await page.goto('/');
        await expect(page.getByTestId('tool-link').first()).toBeVisible();
        await chooseScheme(page, scheme);
        await chooseFromAccountMenu(page, 'menu-admin-settings');
        const widgets = page.getByTestId('settings-widgets');
        await widgets.scrollIntoViewIfNeeded();
        await expectLabelsFit(widgets.getByRole('radiogroup', { name: 'Time', exact: true }), 'Time');
        await expectLabelsFit(widgets.getByRole('radiogroup', { name: 'Units', exact: true }), 'Units');
      });

      test('the account menu: Theme', async ({ page }) => {
        await setScheme(page, width, scheme);
        const { services, categories } = makeStatusTiles(['UP']);
        await mockApi(page, services as never, categories, 'admin');
        await page.goto('/');
        await expectScheme(page, scheme);
        await page.getByTestId('user-menu-trigger').click();
        await expect(page.getByTestId('theme-system')).toBeVisible();
        await expectLabelsFit(page.getByTestId('user-menu'), 'Theme');
      });

      test('Admin Panel: the Sign-up choice', async ({ page }) => {
        await setScheme(page, width, scheme);
        const { services, categories } = makeStatusTiles(['UP']);
        await mockApi(page, services as never, categories, 'admin');
        await mockServerSettings(page, {});
        await page.goto('/');
        await expectScheme(page, scheme);
        await chooseFromAccountMenu(page, 'menu-admin-settings');
        const row = page.getByTestId('setting-row-HOMEPAD_REGISTRATION');
        await row.scrollIntoViewIfNeeded();
        await row.getByRole('button', { name: 'Edit Sign-up' }).click();
        await expectLabelsFit(row, 'Sign-up');
      });

      test('the tile editor: Click action', async ({ page }) => {
        await setScheme(page, width, scheme);
        const { services, categories } = makeStatusTiles(['UP']);
        await mockApi(page, services as never, categories, 'admin');
        await page.goto('/');
        await expectScheme(page, scheme);
        await chooseFromGearMenu(page, 'gear-edit-dashboard');
        await page.getByTestId('tile-edit').first().click();
        const group = page.getByRole('radiogroup', { name: 'Click action' });
        await expect(group).toBeVisible();
        await expectLabelsFit(group, 'Click action');
      });

      test('Accounts: Add an adult role', async ({ page }) => {
        await setScheme(page, width, scheme);
        await mockAdminAccounts(page, {}, { registration: 'open' });
        await page.goto('/');
        await expectScheme(page, scheme);
        await chooseFromAccountMenu(page, 'menu-accounts');
        await page.getByRole('button', { name: '+ Add an adult' }).click();
        const group = page.getByRole('radiogroup', { name: 'Role', exact: true });
        await expect(group).toBeVisible();
        await expectLabelsFit(group, 'Add an adult role');
      });
    });
  }
}

// #883: the wrap fallback. When a segment's row of items can't fit its
// container, the group wraps: the items flow onto more rows, each still whole
// and padded, the group stays inside its container, and choosing an option
// still moves nothing. No shipped segment needs it at 320px today, so the
// test narrows Tile density's container to 150px to force it.
for (const scheme of ['light', 'dark'] as const) {
  test(`a segment that can't fit wraps, whole and still — 320px ${scheme}`, async ({ page }) => {
    await setScheme(page, 320, scheme);
    await mockWidgets(page, { info: INFO_ON, hiddenWidgets: [] });
    await page.goto('/');
    await expect(page.getByTestId('tool-link').first()).toBeVisible();
    await chooseScheme(page, scheme);
    await chooseFromAccountMenu(page, 'menu-my-settings');
    const group = page.getByTestId('density-toggle');
    await expect(group).toBeVisible();
    await group.evaluate((g) => {
      (g.parentElement as HTMLElement).style.width = '150px';
    });
    const rows = () =>
      group.evaluate((g) => new Set([...g.querySelectorAll('[data-slot="segment-item"]')].map((i) => Math.round(i.getBoundingClientRect().top))).size);
    expect(await rows(), 'the items wrap onto more than one row').toBeGreaterThan(1);
    await expectLabelsFit(group, 'Tile density, wrapped');
    const boxes = () =>
      group.evaluate((g) =>
        [g, ...g.querySelectorAll('[data-slot="segment-item"]')].map((e) => {
          const r = e.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height];
        }),
      );
    const before = await boxes();
    await page.getByTestId('density-list').click();
    await expect(page.getByTestId('density-list')).toHaveAttribute('aria-checked', 'true');
    expect(await boxes(), 'choosing an option moves nothing').toEqual(before);
  });
}
