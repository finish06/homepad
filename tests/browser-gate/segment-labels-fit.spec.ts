import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { mockApi, makeStatusTiles } from './mockApi';
import { mockServerSettings } from './serverSettingsMocks';
import { mockAdminAccounts } from './kidMocks';
import { INFO_ON, mockWidgets } from './widgetMocks';
import { chooseFromAccountMenu, chooseFromGearMenu } from './menus';

// 18.15.0 regression (after the design-system v2 rounds): at 390px the Tile
// density segment cut "Compact" to "Compac". Every segmented control and
// radio group migrated in R4–R10 must show each label whole on the narrow
// phones, light and dark: no item, and no text inside an item, is wider than
// its own box (scrollWidth <= clientWidth). The text is never shrunk below the
// design system's 14px (`text-sm`) to get there.

const ITEMS = '[data-slot="segment-item"], [data-slot="radio-group-item"]';

async function setScheme(page: Page, width: number, scheme: 'light' | 'dark') {
  await page.setViewportSize({ width, height: 800 });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  // Seed the stored theme once, before the first load only, so a later
  // choice in the account menu is never overwritten.
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('seeded-theme')) {
      sessionStorage.setItem('seeded-theme', '1');
      localStorage.setItem('homepad.theme', s);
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

// Every item in `scope`, and every element inside it that has text, keeps its
// content inside its own box; the label text is at least 14px.
async function expectLabelsFit(scope: Locator, what: string) {
  const items = scope.locator(ITEMS);
  const n = await items.count();
  expect(n, `${what}: no segment or radio items found`).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const item = items.nth(i);
    await item.scrollIntoViewIfNeeded();
    const report = await item.evaluate((el) => {
      const boxes = [el, ...el.querySelectorAll<HTMLElement>('*')].filter(
        (e) => e === el || [...e.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim()),
      );
      return boxes.map((e) => ({
        text: (e.textContent ?? '').trim(),
        scroll: e.scrollWidth,
        client: e.clientWidth,
        vscroll: e.scrollHeight,
        vclient: e.clientHeight,
        font: parseFloat(getComputedStyle(e).fontSize),
      }));
    });
    // And the label keeps the item's padding: it sits inside the content box,
    // not squeezed into the padding.
    const pad = await item.evaluate((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const inner = { left: r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) };
      const label = [...el.querySelectorAll<HTMLElement>('span')].find((x) => !x.getAttribute('aria-hidden') && x.textContent!.trim());
      if (!label) return null;
      const l = label.getBoundingClientRect();
      return { text: label.textContent!.trim(), inLeft: l.left >= inner.left - 0.5, inRight: l.right <= inner.right + 0.5 };
    });
    if (pad) expect([pad.inLeft, pad.inRight], `${what}: "${pad.text}" runs into the item's padding`).toEqual([true, true]);
    for (const r of report) {
      expect(r.scroll, `${what}: "${r.text}" overflows its box (${r.scroll} > ${r.client})`).toBeLessThanOrEqual(r.client);
      expect(r.vscroll, `${what}: "${r.text}" wraps or is cut vertically (${r.vscroll} > ${r.vclient})`).toBeLessThanOrEqual(r.vclient);
      expect(r.font, `${what}: "${r.text}" is under 14px`).toBeGreaterThanOrEqual(14);
    }
  }
  // An item can't shrink below its label, so the whole group must fit too:
  // inside the element that holds it, inside the viewport, and the page never
  // scrolls sideways (#884 review).
  const fit = await scope.evaluate((el, sel) => {
    const group = (el.matches('[data-slot="segment"], [data-slot="radio-group"]') ? el : el.querySelector(sel)) as HTMLElement;
    const g = group.getBoundingClientRect();
    const p = group.parentElement!.getBoundingClientRect();
    return {
      left: g.left, right: g.right, parentLeft: p.left, parentRight: p.right,
      viewport: document.documentElement.clientWidth,
      pageScroll: document.documentElement.scrollWidth,
    };
  }, '[data-slot="segment"], [data-slot="radio-group"]');
  expect(fit.left, `${what}: the group starts outside its container`).toBeGreaterThanOrEqual(fit.parentLeft - 0.5);
  expect(fit.right, `${what}: the group runs past its container`).toBeLessThanOrEqual(fit.parentRight + 0.5);
  expect(fit.left, `${what}: the group starts off-screen`).toBeGreaterThanOrEqual(0);
  expect(fit.right, `${what}: the group runs past the viewport`).toBeLessThanOrEqual(fit.viewport + 0.5);
  expect(fit.pageScroll, `${what}: the page scrolls sideways`).toBeLessThanOrEqual(fit.viewport);
}

for (const width of [360, 390]) {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(`segment and radio labels fit — ${width}px ${scheme}`, () => {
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
