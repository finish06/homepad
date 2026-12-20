import { test, expect } from './fixtures';
import type { Locator, Page, Route } from '@playwright/test';
import { mockApi, makeCategorized } from './mockApi';
import { animationsDone, chooseFromGearMenu } from './menus';
import { mockKidSession } from './kidMocks';

// SPEC-edit-mode-controls AC-042 – AC-044 — the box menu, the arrange toolbar
// and the icon set in a real browser, against the built app with the API
// mocked. jsdom covers the DOM contract (src/grid/box-menu.test.tsx,
// src/app/arrange-toolbar.test.tsx); this covers what only a browser can:
// layout on one line, sticking, focus landing where it should, touch, keys,
// and what the built page draws.
//
// Classic scrollbars on (#518): the default --hide-scrollbars would hide the
// 15px a real desktop scrollbar takes from the page, and with it the widths
// where a line wraps.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

type Role = 'admin' | 'member';
type CatState = { id: string; name: string; sortIndex: number; gridWidth?: number };

// The categories as a small server: rename, width, delete and create change
// it, and the next GET reads it back. `failNext` makes the next write of that
// kind answer 500.
type Server = { cats: CatState[]; failNext: Set<'delete' | 'width'>; writes: string[] };

async function boot(
  page: Page,
  {
    role = 'admin',
    nCats = 3,
    appsPer = 3,
    longTitle = false,
    density = 'compact',
    width = 1440,
    height = 900,
    theme = 'light',
  }: {
    role?: Role;
    nCats?: number;
    appsPer?: number;
    longTitle?: boolean;
    density?: 'large' | 'compact' | 'list';
    width?: number;
    height?: number;
    theme?: 'light' | 'dark';
  } = {},
): Promise<Server> {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: theme });
  const { services, categories } = makeCategorized(nCats, appsPer);
  categories.forEach((c) => (c.gridWidth = 4));
  if (longTitle) categories[0].name = 'Photos, videos and every other kind of media we keep';
  await mockApi(page, services, categories, role, density);
  const server: Server = { cats: categories.map((c) => ({ ...c })), failNext: new Set(), writes: [] };
  await page.route('**/api/categories', async (route: Route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      const name = (req.postDataJSON() as { name: string }).name;
      const cat = { id: `cat-new-${server.cats.length + 1}`, name, sortIndex: server.cats.length, gridWidth: 3 };
      server.cats.push(cat);
      server.writes.push(`POST ${name}`);
      return route.fulfill({ status: 201, json: cat });
    }
    return route.fulfill({ json: { categories: server.cats } });
  });
  await page.route('**/api/categories/*', async (route: Route) => {
    const req = route.request();
    const id = new URL(req.url()).pathname.split('/').pop()!;
    const cat = server.cats.find((c) => c.id === id);
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON() as { name?: string; gridWidth?: number };
      if (body.gridWidth !== undefined && server.failNext.delete('width')) return route.fulfill({ status: 500, body: '' });
      if (cat) Object.assign(cat, body);
      server.writes.push(`PATCH ${id} ${JSON.stringify(body)}`);
      return route.fulfill({ status: 200, json: cat ?? {} });
    }
    if (req.method() === 'DELETE') {
      if (server.failNext.delete('delete')) return route.fulfill({ status: 500, body: '' });
      server.cats = server.cats.filter((c) => c.id !== id);
      server.writes.push(`DELETE ${id}`);
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fulfill({ status: 204, body: '' });
  });
  await page.route('**/api/library', (route) => route.fulfill({ json: { library: [] } }));
  await page.goto('/');
  await expect(page.getByTestId('app-grid-box').first()).toBeVisible();
  return server;
}

async function arrange(page: Page) {
  await chooseFromGearMenu(page, 'gear-edit-dashboard');
  await expect(page.getByTestId('arrange-toolbar')).toBeVisible();
}

const box = (page: Page, name: string) =>
  page.getByTestId('app-grid-box').filter({ has: page.getByTestId('box-title').getByText(name, { exact: true }) });
const manage = (page: Page, name: string) => page.getByRole('button', { name: `Manage ${name}`, exact: true });
const menu = (page: Page) => page.getByTestId('box-menu-content');

async function openMenu(page: Page, name: string) {
  await manage(page, name).click();
  await expect(menu(page)).toBeVisible();
  await animationsDone(page);
  return menu(page);
}

const rect = (l: Locator) => l.evaluate((n) => n.getBoundingClientRect().toJSON() as DOMRect);
function sameBox(a: DOMRect, b: DOMRect, what: string) {
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[k] - b[k]), `${what}: ${k} moved`).toBeLessThan(0.5);
}

// ── The box menu: mouse, keyboard, touch (AC-001 – AC-006, AC-008) ──────────

test.describe('box menu', () => {
  // TC-001
  test('by mouse: open, Rename…, save; focus back on Manage', async ({ page }) => {
    await boot(page);
    await arrange(page);
    const m = await openMenu(page, 'Group 1');
    await expect(m.getByRole('menuitem')).toHaveText(['Rename…', 'Delete box…']);
    // SPEC-box-layout-fill §6.1 — Tiles across; Third (span 4) maps to 3.
    await expect(m.getByRole('menuitemradio')).toHaveText(['Auto', '1 tile', '2 tiles', '3 tiles', '4 tiles', '5 tiles', '6 tiles']);
    await expect(m.getByRole('menuitemradio', { name: '3 tiles' })).toHaveAttribute('aria-checked', 'true');
    await m.getByRole('menuitem', { name: 'Rename…' }).click();
    await expect(menu(page)).toHaveCount(0);
    const input = box(page, 'Group 1').getByTestId('box-rename-input');
    await expect(input).toBeFocused();
    await input.fill('Movies');
    await input.press('Enter');
    await expect(box(page, 'Movies').getByTestId('box-title')).toHaveText('Movies');
    await expect(manage(page, 'Movies')).toBeFocused();
  });

  // TC-002
  test('by keyboard: Enter, arrows wrap, Home, End, Escape, Space, Tab, ↓', async ({ page }) => {
    await boot(page);
    await arrange(page);
    await manage(page, 'Group 2').focus();
    await page.keyboard.press('Enter');
    const m = menu(page);
    await expect(m.getByRole('menuitem', { name: 'Rename…' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(m.getByRole('menuitem', { name: 'Delete box…' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(m.getByRole('menuitem', { name: 'Rename…' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(m.getByRole('menuitem', { name: 'Delete box…' })).toBeFocused();
    await page.keyboard.press('Home');
    await expect(m.getByRole('menuitem', { name: 'Rename…' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(manage(page, 'Group 2')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(m.getByRole('menuitem', { name: 'Rename…' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(menu(page)).toHaveCount(0);
    await manage(page, 'Group 2').focus();
    await page.keyboard.press('ArrowDown');
    await expect(m.getByRole('menuitem', { name: 'Rename…' })).toBeFocused();
    await page.keyboard.press('Escape');
    // D-9 — Escape never leaves arrange mode.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('arrange-toolbar')).toBeVisible();
  });

  test('a click outside closes the menu and does not move focus', async ({ page }) => {
    await boot(page);
    await arrange(page);
    await openMenu(page, 'Group 1');
    await page.mouse.click(700, 880);
    await expect(menu(page)).toHaveCount(0);
    await expect(manage(page, 'Group 1')).not.toBeFocused();
    await expect(page.getByTestId('arrange-toolbar')).toBeVisible();
  });

  // TC-005, AC-006
  for (const [label, w, h] of [
    ['phone 390', 390, 844],
    ['phone 360', 360, 780],
    ['iPad 820', 820, 1180],
  ] as const) {
    test(`by touch, ${label}: 44px targets, tap outside closes, Rename… opens the row`, async ({ page }) => {
      await boot(page, { width: w, height: h, longTitle: true });
      await arrange(page);
      const name = 'Photos, videos and every other kind of media we keep';
      const btn = manage(page, name);
      const b = (await btn.boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
      await btn.tap();
      const m = menu(page);
      await expect(m).toBeVisible();
      await animationsDone(page);
      for (const item of await m.locator('[role^="menuitem"]').all()) {
        // 44px, give or take sub-pixel rounding of the popup's position.
        expect((await item.boundingBox())!.height, 'a menu item under 44px').toBeGreaterThanOrEqual(43.9);
      }
      // A popover under `⋯` (or flipped above), inside the screen.
      const mb = (await m.boundingBox())!;
      expect(mb.x).toBeGreaterThanOrEqual(0);
      expect(mb.x + mb.width).toBeLessThanOrEqual(w);
      await page.getByTestId('arrange-toolbar-label').tap();
      await expect(menu(page)).toHaveCount(0);
      await expect(btn).not.toBeFocused();
      await btn.tap();
      await expect(menu(page)).toBeVisible();
      await animationsDone(page);
      await menu(page).getByRole('menuitem', { name: 'Rename…' }).tap();
      await expect(box(page, name).getByTestId('box-rename-input')).toBeVisible();
    });
  }

  test('`⋯` never starts a drag; the grip still does (AC-008)', async ({ page }) => {
    await boot(page);
    await arrange(page);
    const btn = manage(page, 'Group 1');
    const b = (await btn.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 200, b.y + 120, { steps: 8 });
    await expect(page.locator('.app-grid-box.is-grabbed')).toHaveCount(0);
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('box-title')).toHaveText(['Group 1', 'Group 2', 'Group 3']);
  });
});

// ── Rename, width and delete through the menu (AC-005, AC-010 – AC-014) ─────

test.describe('flows through the menu', () => {
  // TC-004
  // SPEC-box-layout-fill §6.1, AC-041 (TC-002) — the width became Tiles across.
  test('tiles across: 1 tile applies, is announced, keeps focus; a failed save goes back', async ({ page }) => {
    const server = await boot(page);
    await arrange(page);
    let m = await openMenu(page, 'Group 1');
    await m.getByRole('menuitemradio', { name: '1 tile' }).click();
    await expect(menu(page)).toHaveCount(0);
    await expect(manage(page, 'Group 1')).toBeFocused();
    await expect(page.getByTestId('app-grid-announce')).toHaveText('Group 1 now shows up to 1 tile across.');
    expect(server.writes).toContain('PATCH cat-1 {"tilesAcross":1,"gridWidth":3}');
    m = await openMenu(page, 'Group 1');
    await expect(m.getByRole('menuitemradio', { name: '1 tile' })).toHaveAttribute('aria-checked', 'true');
    server.failNext.add('width');
    await m.getByRole('menuitemradio', { name: 'Auto' }).click();
    await expect.poll(() => server.failNext.has('width')).toBe(false);
    await expect(page.getByTestId('app-grid-announce')).toHaveText("Couldn't save. Group 1 is back to 1 tile across.");
    m = await openMenu(page, 'Group 1');
    await expect(m.getByRole('menuitemradio', { name: '1 tile' })).toHaveAttribute('aria-checked', 'true');
  });

  // TC-003
  test('delete: confirm on Cancel, Escape back to Manage, then delete; focus on the next box', async ({ page }) => {
    const server = await boot(page);
    await arrange(page);
    await (await openMenu(page, 'Group 1')).getByRole('menuitem', { name: 'Delete box…' }).click();
    const confirm = box(page, 'Group 1').getByTestId('box-delete-confirm');
    await expect(confirm).toHaveText('Delete Group 1? Its apps move to Uncategorized.Delete boxCancel');
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    await expect(manage(page, 'Group 1')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(menu(page).getByRole('menuitem', { name: 'Rename…' })).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(confirm.getByRole('button', { name: 'Delete box' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('box-title')).toHaveText(['Group 2', 'Group 3', 'Uncategorized']);
    await expect(box(page, 'Uncategorized').getByTestId('tool-link')).toHaveCount(3);
    await expect(manage(page, 'Group 2')).toBeFocused();
    expect(server.writes).toContain('DELETE cat-1');
  });

  test('delete: a failed DELETE brings the box back with focus on its Manage', async ({ page }) => {
    const server = await boot(page);
    await arrange(page);
    server.failNext.add('delete');
    await (await openMenu(page, 'Group 2')).getByRole('menuitem', { name: 'Delete box…' }).click();
    await box(page, 'Group 2').getByRole('button', { name: 'Delete box' }).click();
    await expect(page.getByTestId('box-title')).toHaveText(['Group 1', 'Group 2', 'Group 3']);
    await expect(manage(page, 'Group 2')).toBeFocused();
  });

  test('deleting the only box sends focus to Done', async ({ page }) => {
    await boot(page, { nCats: 1 });
    await arrange(page);
    await (await openMenu(page, 'Group 1')).getByRole('menuitem', { name: 'Delete box…' }).click();
    await box(page, 'Group 1').getByRole('button', { name: 'Delete box' }).click();
    await expect(page.getByTestId('exit-edit-mode')).toBeFocused();
  });

  test('rename: Escape closes the row unsaved and returns to Manage; only one of rename and delete opens', async ({ page }) => {
    const server = await boot(page);
    await arrange(page);
    await (await openMenu(page, 'Group 3')).getByRole('menuitem', { name: 'Rename…' }).click();
    const input = box(page, 'Group 3').getByTestId('box-rename-input');
    await input.fill('Nope');
    await (await openMenu(page, 'Group 3')).getByRole('menuitem', { name: 'Delete box…' }).click();
    await expect(input).toHaveCount(0);
    await expect(box(page, 'Group 3').getByTestId('box-delete-confirm')).toBeVisible();
    await (await openMenu(page, 'Group 3')).getByRole('menuitem', { name: 'Rename…' }).click();
    await expect(box(page, 'Group 3').getByTestId('box-delete-confirm')).toHaveCount(0);
    await expect(input).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(manage(page, 'Group 3')).toBeFocused();
    expect(server.writes.filter((w) => w.startsWith('PATCH'))).toEqual([]);
  });
});

// ── The toolbar (AC-017 – AC-026) ───────────────────────────────────────────

test.describe('toolbar', () => {
  // TC-006
  for (const [w, h] of [
    [390, 844],
    [1440, 900],
  ] as const) {
    test(`sticks under the top bar to the bottom of a long page, ${w}; Done leaves and focuses the Gear`, async ({ page }) => {
      await boot(page, { width: w, height: h, nCats: w > 800 ? 24 : 8, appsPer: 6 });
      await arrange(page);
      const bar = page.getByTestId('arrange-toolbar');
      await expect(page.getByTestId('exit-edit-mode')).toBeFocused();
      const before = await rect(bar);
      const tall = await page.evaluate(() => document.documentElement.scrollHeight / window.innerHeight);
      expect(tall, 'the fixture must be taller than three screens').toBeGreaterThan(3);
      for (const y of [400, 1600, 100_000]) {
        await page.evaluate((top) => window.scrollTo(0, top), y);
        await page.waitForFunction(() => new Promise((r) => requestAnimationFrame(() => r(true))));
        const header = await rect(page.getByTestId('app-header'));
        const now = await rect(bar);
        expect(Math.abs(now.top - header.bottom), `scrolled to ${y}: the bar is not under the top bar`).toBeLessThan(1);
        expect(now.width).toBeCloseTo(before.width, 1);
        expect(now.height).toBeCloseTo(before.height, 1);
      }
      // AC-019 — solid, never glass.
      expect(await bar.evaluate((n) => getComputedStyle(n).backdropFilter)).toBe('none');
      expect(await bar.evaluate((n) => getComputedStyle(n).backgroundColor)).not.toMatch(/rgba\(.*, 0(\.\d+)?\)$/);
      await page.getByTestId('exit-edit-mode').click();
      await expect(bar).toHaveCount(0);
      await expect(page.getByTestId('settings-gear')).toBeFocused();
    });
  }

  test('arranging moves the content by exactly the toolbar, once (AC-024)', async ({ page }) => {
    await boot(page);
    const first = page.getByTestId('app-grid-box').first();
    const y0 = (await rect(first)).top;
    await arrange(page);
    const bar = await rect(page.getByTestId('arrange-toolbar'));
    const mb = await page.getByTestId('arrange-toolbar').evaluate((n) => parseFloat(getComputedStyle(n).marginBottom));
    // The box header grows nothing in arrange mode (the `⋯` sits in its line).
    expect((await rect(first)).top - y0).toBeCloseTo(bar.height + mb, 0);
  });

  // TC-008, AC-021
  test('Add box and Add apps open their dialogs; focus comes back to the button', async ({ page }) => {
    const server = await boot(page);
    await arrange(page);
    const addBox = page.getByRole('button', { name: 'Add box' });
    await addBox.click();
    await page.getByTestId('add-box-input').fill('Games');
    await page.getByTestId('add-box-create').click();
    await expect(page.getByTestId('add-box-modal')).toHaveCount(0);
    await expect(page.getByTestId('box-title').getByText('Games')).toBeVisible();
    await expect(addBox).toBeFocused();
    expect(server.writes).toContain('POST Games');
    await addBox.click();
    await page.getByTestId('add-box-cancel').click();
    await expect(addBox).toBeFocused();
    const addApps = page.getByRole('button', { name: 'Add apps' });
    await addApps.click();
    await expect(page.getByTestId('library-close')).toBeVisible();
    await page.getByTestId('library-close').click();
    await expect(page.getByTestId('library-close')).toHaveCount(0);
    await expect(addApps).toBeFocused();
    // Q3 = A — no "+ Add box" row in the grid, arranging or not.
    await expect(page.getByTestId('add-box')).toHaveCount(0);
    await page.getByTestId('exit-edit-mode').click();
    await expect(page.getByTestId('add-box')).toHaveCount(0);
    await expect(page.getByText('+ Add box')).toHaveCount(0);
  });

  // TC-007, AC-023
  test('a Tab-focused tile and a Ctrl-K group jump are never under the toolbar', async ({ page }) => {
    await boot(page, { nCats: 8, appsPer: 6, density: 'compact' });
    await arrange(page);
    const bar = page.getByTestId('arrange-toolbar');
    // Put the fourth box's header just under the toolbar, then walk back.
    await page.evaluate(() => {
      const h = document.querySelectorAll('[data-testid="app-grid-box"]')[3].getBoundingClientRect();
      window.scrollBy(0, h.top - 140);
    });
    await page.locator('[data-testid="app-grid-box"]').nth(3).getByTestId('tool-link').first().focus();
    let checked = 0;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Shift+Tab');
      const at = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement;
        const inGrid = !!a.closest('[data-testid="app-grid"]');
        return { inGrid, top: a.getBoundingClientRect().top, what: a.getAttribute('aria-label') ?? a.textContent };
      });
      if (!at.inGrid) break;
      const barBottom = (await rect(bar)).bottom;
      expect(at.top, `${at.what} is under the toolbar`).toBeGreaterThanOrEqual(barBottom - 1);
      checked += 1;
    }
    expect(checked, 'walked back through the grid').toBeGreaterThan(10);
    // Ctrl-K → a group lower down.
    await page.keyboard.press('Control+k');
    await page.getByTestId('launcher-input').fill('Group 7');
    const row = page.getByTestId('launcher-group-row').first();
    await expect(row).toBeVisible();
    while ((await row.getAttribute('aria-selected')) !== 'true') await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    const heading = box(page, 'Group 7').getByTestId('box-title');
    await expect(heading).toBeFocused();
    await page.waitForTimeout(400);
    expect((await rect(heading)).top).toBeGreaterThanOrEqual((await rect(bar)).bottom - 1);
  });
});

// ── One line, no overflow, light and dark (AC-007, AC-022, AC-044) ──────────

async function checkOneLine(page: Page, w: number) {
  // Measure with the real font (Inter), not a wider fallback drawn before it
  // loads: CI's fallback cut the 360 label by 1px.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // No horizontal scroll.
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${w}: the page scrolls sideways`).toBeLessThanOrEqual(0);
  // The toolbar: one row, every control inside it, the label not cut.
  const bar = page.getByTestId('arrange-toolbar');
  const tb = await rect(bar);
  for (const c of await bar.locator('button, [data-testid="arrange-toolbar-label"]').all()) {
    const r = await rect(c);
    expect(r.top, `${w}: a toolbar item starts above the bar`).toBeGreaterThanOrEqual(tb.top);
    expect(r.bottom, `${w}: a toolbar item wraps below the bar`).toBeLessThanOrEqual(tb.bottom);
    expect(r.right, `${w}: a toolbar item runs off the bar`).toBeLessThanOrEqual(tb.right);
  }
  const label = page.getByTestId('arrange-toolbar-label');
  const cut = await label.evaluate((n) => n.scrollWidth - n.clientWidth);
  expect(cut, `${w}: the toolbar label is cut`).toBeLessThanOrEqual(0);
  // 44px buttons on a coarse pointer (the gate project has touch).
  for (const b of await bar.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Every box header from 280px: one line, the arrange height (32px, 44px on
  // the gate's coarse pointer, SPEC-box-layout-fill D-15). Every control in
  // it sits on the title's line, and `⋯` is inside its box. (Below 280px the
  // chips take a second line, D-16: box-layout-fill.spec.ts checks that.)
  for (const header of await page.locator('.app-grid-box-header').all()) {
    const h = await rect(header);
    if ((await rect(header.locator('xpath=..'))).width < 280) continue;
    expect(h.height, `${w}: a box header is two lines`).toBeLessThanOrEqual(44.5);
    const title = await rect(header.getByTestId('box-title'));
    const mid = title.top + title.height / 2;
    for (const c of await header.locator('button, [data-testid="box-count"], [data-testid="box-status-badge"]').all()) {
      const r = await rect(c);
      expect(Math.abs(r.top + r.height / 2 - mid), `${w}: a header control is off the title's line`).toBeLessThan(2);
    }
    const boxEl = await rect(header.locator('xpath=..'));
    const menuBtn = header.getByTestId('box-menu');
    if (await menuBtn.count()) expect((await rect(menuBtn)).right).toBeLessThanOrEqual(boxEl.right);
  }
}

test.describe('one line at every width', () => {
  for (const w of [360, 390, 820, 1440]) {
    for (const theme of ['light', 'dark'] as const) {
      test(`${w} ${theme}: header and toolbar on one line, no sideways scroll`, async ({ page }) => {
        await boot(page, { width: w, height: 900, theme, longTitle: true, nCats: 4 });
        await arrange(page);
        await expect(page.getByTestId('box-menu')).toHaveCount(4);
        await checkOneLine(page, w);
        // The long title ends in an ellipsis where it doesn't fit; its full
        // name is in the menu button's name (and the title's title attribute).
        const long = page.getByTestId('box-title').first();
        expect(await long.evaluate((n) => getComputedStyle(n).textOverflow)).toBe('ellipsis');
        if (w <= 390) expect(await long.evaluate((n) => n.scrollWidth > n.clientWidth)).toBe(true);
        await expect(page.getByRole('button', { name: /^Manage Photos, videos and every other kind of media we keep$/ })).toHaveCount(1);
      });
    }
  }

  test.describe('fine pointer', () => {
    test.use({ hasTouch: false });
    for (const w of [360, 1440]) {
      test(`${w}: header and toolbar on one line with a mouse`, async ({ page }) => {
        await boot(page, { width: w, height: 900, longTitle: true });
        await arrange(page);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(over).toBeLessThanOrEqual(0);
        const tb = await rect(page.getByTestId('arrange-toolbar'));
        for (const b of await page.getByTestId('arrange-toolbar').getByRole('button').all()) {
          const r = await rect(b);
          expect(r.bottom).toBeLessThanOrEqual(tb.bottom);
          expect(r.right).toBeLessThanOrEqual(tb.right);
        }
        for (const header of await page.locator('.app-grid-box-header').all()) expect((await rect(header)).height).toBeLessThan(40);
      });
    }
  });
});

// ── Nothing moves (AC-040, TC-012) ──────────────────────────────────────────

for (const [w, h] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(`nothing moves, ${w}: \`⋯\`, the header and the toolbar keep their boxes`, async ({ page }) => {
    await boot(page, { width: w, height: h });
    await arrange(page);
    const btn = manage(page, 'Group 1');
    const header = box(page, 'Group 1').locator('.app-grid-box-header');
    const tbButtons = page.getByTestId('arrange-toolbar').getByRole('button');
    const bar = page.getByTestId('arrange-toolbar');
    const snap = async () => ({
      btn: await rect(btn),
      header: await rect(header),
      bar: await rect(bar),
      tb: await Promise.all((await tbButtons.all()).map(rect)),
    });
    // Each check at the top of the page: a press on a box lower down scrolls
    // it into view, which moves everything without anything changing size.
    const check = async (what: string, base: Awaited<ReturnType<typeof snap>>) => {
      await animationsDone(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      const now = await snap();
      sameBox(now.btn, base.btn, `⋯ after ${what}`);
      sameBox(now.header, base.header, `header after ${what}`);
      sameBox(now.bar, base.bar, `toolbar after ${what}`);
      now.tb.forEach((r, i) => sameBox(r, base.tb[i], `toolbar button ${i} after ${what}`));
    };
    const base = await snap();
    await btn.hover();
    await check('hover', base);
    await btn.focus();
    await check('focus', base);
    await btn.click();
    await expect(menu(page)).toBeVisible();
    await check('open', base);
    // Open is drawn on the whole button (AC-039): its fill changes.
    const openFill = await btn.evaluate((n) => getComputedStyle(n).backgroundColor);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await page.mouse.move(0, h - 1);
    await check('close', base);
    expect(await btn.evaluate((n) => getComputedStyle(n).backgroundColor)).not.toBe(openFill);
    await (await openMenu(page, 'Group 2')).getByRole('menuitem', { name: 'Rename…' }).click();
    await check('rename open on another box', base);
    await page.keyboard.press('Escape');
    await check('rename closed', base);
    for (const b of await tbButtons.all()) {
      await b.hover();
      await check('toolbar hover', base);
    }
    await page.getByRole('button', { name: 'Add box' }).click();
    await check('Add box open', base);
    await page.getByTestId('add-box-cancel').click();
    await check('Add box closed', base);
  });
}

// ── One icon set, on the built page (AC-027 – AC-031, AC-043) ───────────────

test('no control draws a text glyph, and every icon-only control has a name', async ({ page }) => {
  await boot(page, { density: 'large' });
  await arrange(page);
  await page.getByTestId('tile-favorite').first().click();
  const report = async (scopes: string) =>
    page.evaluate((sel) => {
      const GLYPH = /[⠿✎☆★▢✕]/u;
      const bad: string[] = [];
      for (const scope of document.querySelectorAll(sel)) {
        for (const el of scope.querySelectorAll<HTMLElement>('button, [role="img"]')) {
          // D-7 — the status marks keep their symbols (✓︎ ▲︎ ✕︎ ?︎) as text.
          if (el.closest('[data-testid="tile-status"]')) continue;
          const text = (el.textContent ?? '').trim();
          if (GLYPH.test(text)) bad.push(`glyph "${text}" in ${el.outerHTML.slice(0, 80)}`);
          const name = el.getAttribute('aria-label') ?? el.getAttribute('aria-labelledby') ?? '';
          if (!text && !name.trim()) bad.push(`no name: ${el.outerHTML.slice(0, 80)}`);
          for (const svg of el.querySelectorAll('svg')) {
            if (svg.getAttribute('aria-hidden') !== 'true') bad.push(`svg not hidden in ${el.outerHTML.slice(0, 60)}`);
          }
        }
      }
      return bad;
    }, scopes);
  expect(await report('[data-testid="app-grid"], [data-testid="arrange-toolbar"]')).toEqual([]);
  // Every grip, pencil and star is an SVG; the star fills when on.
  for (const id of ['tile-drag-handle', 'tile-edit', 'tile-favorite', 'box-drag-handle', 'box-menu']) {
    await expect(page.getByTestId(id).first().locator('svg')).toHaveCount(1);
  }
  await expect(page.getByRole('button', { name: 'Unpin Service 1 from favorites' }).first().locator('svg')).toHaveAttribute('fill', 'currentColor');
  await expect(page.getByRole('button', { name: 'Pin Service 2 to favorites' }).locator('svg')).toHaveAttribute('fill', 'none');
  // The tile edit dialog, for an app with no icon: the icon and the words.
  await page.getByTestId('tile-edit').first().click();
  const empty = page.getByTestId('tile-icon-empty');
  await expect(empty).toBeVisible();
  await expect(empty).toHaveText('No icon set');
  await expect(empty.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  expect(await report('[data-testid="tile-edit-modal"]')).toEqual([]);
});

// #943 — the tile grip never sits on the app icon. In List, and Compact above
// 640, the icon plate is at the tile's left edge, where the bottom-left grip
// painted over its corner; there the grip lives in the tile's left padding
// (the stacked phone Compact tile keeps its reserved corner). Its
// painted box and its dots clear the plate, its 44px hit area stays (the
// gate's pointer is coarse) without reaching the next tile's controls, and
// nothing in the tile moves between view and arrange mode.
type R = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: R, b: R) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
for (const width of [1440, 390]) {
  test(`${width}: the tile grip clears the icon in every density, keeps 44px, and arranging moves nothing (#943)`, async ({ page }) => {
    for (const density of ['large', 'compact', 'list'] as const) {
      await boot(page, { density, width, height: 900 });
      const tile = box(page, 'Group 1').locator('.app-grid-tool-wrap').first();
      const inTile = (sel: string) =>
        tile.evaluate((w, sel) => {
          const t = w.getBoundingClientRect();
          return Array.from(w.querySelectorAll(sel)).map((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left - t.left, top: r.top - t.top, right: r.right - t.left, bottom: r.bottom - t.top };
          });
        }, sel);
      const viewIcon = (await inTile('.app-grid-tool-icon'))[0];
      const viewName = (await inTile('.app-grid-tool-name'))[0];
      await arrange(page);
      const icon = (await inTile('.app-grid-tool-icon'))[0];
      expect(icon, `${density}: the icon moved when arranging`).toEqual(viewIcon);
      expect((await inTile('.app-grid-tool-name'))[0], `${density}: the name moved when arranging`).toEqual(viewName);
      const grip = (await inTile('[data-testid="tile-drag-handle"]'))[0];
      expect(overlaps(grip, icon), `${density}: the grip's box ${JSON.stringify(grip)} is on the icon ${JSON.stringify(icon)}`).toBe(false);
      for (const dot of await inTile('[data-testid="tile-drag-handle"] svg circle')) {
        expect(overlaps(dot, icon), `${density}: a grip dot is on the icon`).toBe(false);
      }
      // The icon's whole box as drawn: a clip-path inset trims its sides.
      const svg = (await inTile('[data-testid="tile-drag-handle"] svg'))[0];
      const inset = await tile.locator('[data-testid="tile-drag-handle"] svg').evaluate((el) => {
        const m = /^inset\(0(?:px)? (\d+(?:\.\d+)?)px\)$/.exec(getComputedStyle(el).clipPath);
        return m ? Number(m[1]) : 0;
      });
      const drawn = { ...svg, left: svg.left + inset, right: svg.right - inset };
      expect(overlaps(drawn, icon), `${density}: the grip's icon box ${JSON.stringify(drawn)} reaches the plate`).toBe(false);
      // The stacked phone Compact tile keeps the corner its arrange height reserves.
      if (width < 641 && density === 'compact') {
        const t = await tile.evaluate((w) => w.getBoundingClientRect().height);
        expect(Math.round(t - grip.bottom), 'phone Compact: the grip is in the bottom-left corner').toBe(4);
        expect(Math.round(grip.left)).toBe(4);
      }
      // The hit area: 44×44, centred on the grip's row.
      const hit = await tile.getByTestId('tile-drag-handle').evaluate((b) => {
        const s = getComputedStyle(b, '::before');
        return { w: parseFloat(s.width), h: parseFloat(s.height) };
      });
      expect(hit, `${density}: the grip's hit area`).toEqual({ w: 44, h: 44 });
      const g = (await tile.getByTestId('tile-drag-handle').boundingBox())!;
      for (const [x, y] of [
        [g.x + g.width / 2, g.y + g.height / 2 - 20],
        [g.x + g.width / 2, g.y + g.height / 2 + 20],
      ]) {
        const hitId = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.dataset.testid ?? null, [x, y]);
        expect(hitId, `${density}: a press 20px from the grip's centre (${x}, ${y})`).toBe('tile-drag-handle');
      }
      // The grip's hit area never takes a press meant for another control:
      // the pencil and star of every tile on screen still get their centres
      // (one under the sticky header or toolbar is that bar's, not a grip's).
      for (const id of ['tile-edit', 'tile-favorite']) {
        for (const el of await page.getByTestId(id).all()) {
          const b = (await el.boundingBox())!;
          const at = await page.evaluate(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            if (!hit) return null;
            return { id: hit.closest('button')?.dataset.testid ?? null, inTile: !!hit.closest('.app-grid-tool-wrap') };
          }, [b.x + b.width / 2, b.y + b.height / 2]);
          if (!at) continue; // off screen
          expect(at.id, `${density}: ${id} centre`).not.toBe('tile-drag-handle');
          if (at.inTile) expect(at.id, `${density}: ${id} centre`).toBe(id);
        }
      }
      await page.getByTestId('exit-edit-mode').click();
    }
  });
}

// TC-009 — the star goes outline → filled → outline in the same box, recoloured.
test('the star toggles in place, recoloured, same box (AC-030, AC-032)', async ({ page }) => {
  for (const density of ['large', 'compact', 'list'] as const) {
    await boot(page, { density });
    await arrange(page);
    // The tile's own star (pinning adds a Favorites box above, which moves
    // the whole grid down; the star's box is measured in its tile).
    const star = box(page, 'Group 1').getByTestId('tile-favorite').first();
    const inTile = async (l: Locator) =>
      l.evaluate((n) => {
        const r = n.getBoundingClientRect();
        const t = n.closest('.app-grid-tool-wrap')!.getBoundingClientRect();
        // From the tile's top-right corner, where the star is anchored (a
        // List row can change width when the Favorites box joins the page).
        return new DOMRect(t.right - r.right, r.y - t.y, r.width, r.height).toJSON() as DOMRect;
      });
    const b0 = await inTile(star);
    const s0 = await inTile(star.locator('svg'));
    const c0 = await star.evaluate((n) => getComputedStyle(n).color);
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await expect(star.locator('svg')).toHaveAttribute('fill', 'currentColor');
    sameBox(await inTile(star), b0, `${density} star`);
    sameBox(await inTile(star.locator('svg')), s0, `${density} star icon`);
    expect(await star.evaluate((n) => getComputedStyle(n).color)).not.toBe(c0);
    expect(s0.width).toBe(18);
    await star.click();
    await expect(star.locator('svg')).toHaveAttribute('fill', 'none');
    await page.getByTestId('exit-edit-mode').click();
  }
});

test('reduced motion: the menu opens without motion (AC-041)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await boot(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await arrange(page);
  await manage(page, 'Group 1').click();
  await expect(menu(page)).toBeVisible();
  const longest = await page.evaluate(() =>
    Math.max(0, ...document.getAnimations().map((a) => Number(a.effect?.getComputedTiming().duration ?? 0))),
  );
  expect(longest).toBeLessThan(1);
});

// ── Roles (AC-035 – AC-037; TC-010, TC-011) ─────────────────────────────────

test('member at 390: stars only, a toolbar with a short label and Done', async ({ page }) => {
  await boot(page, { role: 'member', width: 390, height: 844 });
  await arrange(page);
  const bar = page.getByTestId('arrange-toolbar');
  await expect(bar.getByTestId('arrange-toolbar-label')).toHaveText('Picking favorites');
  await expect(bar.getByRole('button')).toHaveText(['Done']);
  for (const id of ['box-menu', 'box-menu-pending', 'box-drag-handle', 'tile-edit', 'tile-drag-handle', 'toolbar-add-apps', 'toolbar-add-box', 'add-box']) {
    await expect(page.getByTestId(id), `${id} must not render for a member`).toHaveCount(0);
  }
  await expect(page.getByRole('button', { name: /^Manage / })).toHaveCount(0);
  await checkOneLine(page, 390);
  await page.getByRole('button', { name: 'Pin Service 1 to favorites' }).click();
  await expect(page.getByTestId('favorites-box')).toBeVisible();
  await page.getByTestId('exit-edit-mode').click();
  await expect(page.getByTestId('settings-gear')).toBeFocused();
});

test('kid on an iPad: no toolbar, the star icon, Pick favorites in and out', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  const mock = await mockKidSession(page, ['plex', 'jellyfin', 'immich']);
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  const toggle = page.getByTestId('kid-favorites-toggle');
  await expect(toggle.locator('svg')).toHaveAttribute('fill', 'none');
  await toggle.tap();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle.locator('svg')).toHaveAttribute('fill', 'currentColor');
  await expect(page.getByRole('toolbar')).toHaveCount(0);
  await expect(page.getByTestId('box-menu')).toHaveCount(0);
  const star = page.getByTestId('tile-favorite').first();
  await expect(star.locator('svg')).toHaveAttribute('fill', 'none');
  await star.tap();
  await expect(star.locator('svg')).toHaveAttribute('fill', 'currentColor');
  await toggle.tap();
  await expect(page.getByTestId('tile-favorite')).toHaveCount(0);
  expect(mock.forbidden).toEqual([]);
});
