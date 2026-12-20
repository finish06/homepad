import { test, expect } from './fixtures';
import type { Locator, Page } from '@playwright/test';
import { mockApi, makeCategorized } from './mockApi';
import { mockKidSession } from './kidMocks';
import { chooseFromAccountMenu } from './menus';

// SPEC-header-menus-clarity — one meaning per header icon, in a real browser.
// The pencil (test id still `settings-gear`, D-7) edits the page; the avatar
// holds you and the household. TC-001 … TC-005, AC-001, AC-003, AC-004,
// AC-006 – AC-009 and AC-012.

async function opened(menu: Locator) {
  await expect(menu).toBeVisible();
  await menu.evaluate((n) => Promise.all(n.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => undefined));
  return menu;
}

// The open edit menu's items and labels, in order.
async function editMenuShape(menu: Locator) {
  return menu.evaluate((m) =>
    Array.from(m.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="separator"], [data-testid]'))
      .map((el) => {
        const id = el.getAttribute('data-testid');
        const role = el.getAttribute('role');
        if (role === 'separator') return '—';
        if (id === 'gear-menu-section-admin') return 'Administration';
        if (id === 'gear-menu-note') return 'note';
        if (id && (role === 'menuitem' || role === 'menuitemcheckbox')) return id;
        return null;
      })
      .filter(Boolean),
  );
}

async function boot(page: Page, role: 'admin' | 'member') {
  const { services, categories } = makeCategorized(2, 3);
  await mockApi(page, services, categories, role);
  await page.goto('/');
  await expect(page.getByTestId('settings-gear')).toBeVisible();
}

test('TC-001 (admin): the pencil menu, Arrange on and off, focus back on the pencil', async ({ page }) => {
  await boot(page, 'admin');
  const pencil = page.getByTestId('settings-gear');
  // AC-001 — a pencil, named for what the menu does.
  await expect(pencil).toHaveAccessibleName('Edit dashboard');
  await expect(pencil.locator('svg.lucide-pencil')).toBeVisible();
  // The same 20px glyph slot the gear had (D-1).
  const glyph = (await pencil.locator('svg').boundingBox())!;
  expect([Math.round(glyph.width), Math.round(glyph.height)]).toEqual([20, 20]);
  await expect(pencil).toHaveText('');

  await pencil.click();
  const menu = await opened(page.getByTestId('gear-menu'));
  // AC-002 / AC-003
  await expect(menu).toHaveAccessibleName('Edit dashboard');
  await expect(menu).not.toContainText(/my dashboard/i);
  expect(await editMenuShape(menu)).toEqual(['gear-edit-dashboard', '—', 'Administration', 'gear-add-apps', 'gear-add-custom-app']);
  await expect(page.getByTestId('gear-menu-section-admin')).toHaveText('Administration');
  await page.getByTestId('gear-edit-dashboard').click();
  // Let the menu finish closing before it is opened again: a reopen during the
  // close animation cancels the animation the open waits on.
  await expect(page.getByTestId('gear-menu')).toHaveCount(0);

  // AC-006 — arranging is on: the toolbar shows and the whole pencil is recoloured.
  await expect(page.getByTestId('arrange-toolbar')).toBeVisible();
  await expect(pencil).toHaveAttribute('data-active', 'true');
  const bg = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
  const activeBg = await bg(pencil);
  expect(activeBg).not.toBe('rgba(0, 0, 0, 0)');

  // Untick from the keyboard: arranging stops, focus returns to the pencil (#869).
  await pencil.focus();
  await page.keyboard.press('Enter');
  await opened(page.getByTestId('gear-menu'));
  await expect(page.getByTestId('gear-edit-dashboard')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('gear-edit-dashboard').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('arrange-toolbar')).toHaveCount(0);
  await expect(pencil).not.toHaveAttribute('data-active', 'true');
  await expect(pencil).toBeFocused();
  expect(await bg(pencil)).not.toBe(activeBg);
});

test('TC-001 (admin): Add apps opens the Library, Add custom app opens the form', async ({ page }) => {
  await boot(page, 'admin');
  await page.getByTestId('settings-gear').click();
  await opened(page.getByTestId('gear-menu'));
  await page.getByTestId('gear-add-apps').click();
  await expect(page.getByTestId('gear-menu')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByTestId('settings-gear').click();
  await opened(page.getByTestId('gear-menu'));
  await page.getByTestId('gear-add-custom-app').click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('TC-002 (member): the pencil menu holds Arrange apps and the note, nothing else', async ({ page }) => {
  await boot(page, 'member');
  await page.getByTestId('settings-gear').click();
  const menu = await opened(page.getByTestId('gear-menu'));
  expect(await editMenuShape(menu)).toEqual(['gear-edit-dashboard', 'note']);
  await expect(page.getByTestId('gear-menu-note')).toHaveText(
    'These tiles and categories are the shared homelab catalog, managed by your admin. Favorite the ones you use most and arrange them on your home screen.',
  );
  await expect(menu).not.toContainText(/administration|add apps|add custom app/i);
  // The note describes Arrange apps, so a screen reader reads it with the item.
  await expect(page.getByTestId('gear-edit-dashboard')).toHaveAccessibleDescription(/shared homelab catalog/);
});

for (const role of ['admin', 'member'] as const) {
  test(`TC-003 (${role}): the avatar menu has no dashboard items, and My settings opens personal settings`, async ({ page }) => {
    await boot(page, role);
    await page.getByTestId('user-menu-trigger').click();
    const menu = await opened(page.getByTestId('user-menu'));
    // AC-007
    await expect(menu).not.toContainText(/go to my dashboard/i);
    await expect(menu).not.toContainText(/my dashboard/i);
    await expect(menu).not.toContainText(/shared homelab catalog/i);
    // AC-008 — My settings right after Appearance, then (admin) Administration, then Log out.
    const items = await menu.getByRole('menuitem').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(items).toEqual(
      role === 'admin'
        ? ['menu-my-settings', 'menu-admin-settings', 'menu-accounts', 'menu-logout']
        : ['menu-my-settings', 'menu-logout'],
    );
    await expect(page.getByTestId('menu-administration-section')).toHaveCount(role === 'admin' ? 1 : 0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('user-menu')).toHaveCount(0);
    await chooseFromAccountMenu(page, 'menu-my-settings');
    await expect(page.getByTestId('settings-personal')).toBeVisible();
  });
}

test('TC-004 (kid): no pencil; the avatar shows the name, Appearance and Sign out', async ({ page }) => {
  await mockKidSession(page, ['immich']);
  await page.goto('/');
  await expect(page.getByTestId('user-menu-trigger')).toBeVisible();
  await expect(page.getByTestId('settings-gear')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit dashboard' })).toHaveCount(0);
  await page.getByTestId('user-menu-trigger').click();
  const menu = await opened(page.getByTestId('user-menu'));
  await expect(page.getByTestId('user-menu-name')).toHaveText('Maya');
  await expect(menu.getByText('Appearance')).toBeVisible();
  const items = await menu.getByRole('menuitem').allTextContents();
  expect(items).toEqual(['Sign out']);
});

// TC-005 / AC-012 — one row, nothing overlapping, both menus inside the
// viewport. The #774 gate holds 640–1180 with web search on and off; this adds
// the phones and the ends of the range the spec names. The wordmark counts:
// on a phone it gives way (clips) rather than draw over the search pill.
const HEADER_CONTROLS: readonly (readonly [string, string])[] = [
  ['wordmark', '.wordmark'],
  ['search', '[data-testid="launcher-trigger"]'],
  ['pencil', '[data-testid="settings-gear"]'],
  ['bell', '[data-testid="alert-bell"]'],
  ['avatar', '[data-testid="user-menu-trigger"]'],
];

// Every control is inside the bar, on its one row, and none overlaps the next.
async function expectOneRow(page: Page, controls: readonly (readonly [string, string])[]) {
  const bar = page.getByTestId('app-header').locator('> div').first();
  // The bar's content box: a control in its padding sits on the glass rim.
  const row = await bar.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const pl = parseFloat(cs.paddingLeft);
    const pr = parseFloat(cs.paddingRight);
    return { x: r.left + pl, y: r.top, width: r.width - pl - pr, height: r.height };
  });
  const boxes = [];
  for (const [name, sel] of controls) {
    const b = await page.getByTestId('app-header').locator(sel).first().boundingBox();
    expect(b, `${name} is rendered`).not.toBeNull();
    boxes.push({ name, ...b! });
  }
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    expect(b.x, `${b.name} starts inside the bar's padding`).toBeGreaterThanOrEqual(row.x - 0.5);
    expect(b.x + b.width, `${b.name} ends inside the bar's padding`).toBeLessThanOrEqual(row.x + row.width + 0.5);
    expect(b.y, `${b.name} is on the row`).toBeGreaterThanOrEqual(row.y - 0.5);
    expect(b.y + b.height, `${b.name} is on the row`).toBeLessThanOrEqual(row.y + row.height + 0.5);
    if (i > 0) {
      const prev = boxes[i - 1];
      const gap = b.x - (prev.x + prev.width);
      expect(gap, `${prev.name} and ${b.name} overlap by ${Math.round(-gap)}px`).toBeGreaterThanOrEqual(-0.5);
    }
  }
  // The bar is a single 44px row plus its padding, not two.
  expect(row.height).toBeLessThan(44 * 2);
  // And the page never scrolls sideways (#405).
  const m = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(m, 'document overflows sideways').toBeLessThanOrEqual(0);
}

for (const width of [320, 360, 390, 768, 1440]) {
  test(`TC-005 / AC-012 at ${width}px: the header is one row and both menus open inside the viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await boot(page, 'admin');
    await expectOneRow(page, HEADER_CONTROLS);

    for (const [trigger, menuId] of [
      ['settings-gear', 'gear-menu'],
      ['user-menu-trigger', 'user-menu'],
    ] as const) {
      await page.getByTestId(trigger).click();
      const menu = await opened(page.getByTestId(menuId));
      const m = (await menu.boundingBox())!;
      expect(m.x, `${menuId} left edge`).toBeGreaterThanOrEqual(0);
      expect(m.x + m.width, `${menuId} right edge`).toBeLessThanOrEqual(width);
      expect(m.y + m.height, `${menuId} bottom edge`).toBeLessThanOrEqual(800);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId(menuId)).toHaveCount(0);
    }
  });
}

// The widest an adult's controls get: the account menu's chunk failed, so its
// slot is the reload button plus Sign out (MenuLoadFailed). On a phone Sign
// out is an icon button named "Sign out", so the row still fits at 320; the
// wordmark clips; nothing draws over the search pill and the page never
// scrolls sideways.
for (const width of [320, 360]) {
  test(`AC-012 at ${width}px with the account menu failed to load: still one row, no overlap, no sideways scroll`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const { services, categories } = makeCategorized(2, 3);
    await mockApi(page, services, categories, 'admin');
    await page.route(/\/assets\/UserMenu-[^/]+\.js$/, (route) => route.abort());
    await page.goto('/');
    const failed = page.getByTestId('menu-load-failed');
    await expect(failed).toBeVisible();
    await expect(page.getByTestId('settings-gear')).toBeVisible();
    await expect(failed.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expectOneRow(page, [
      ['wordmark', '.wordmark'],
      ['search', '[data-testid="launcher-trigger"]'],
      ['pencil', '[data-testid="settings-gear"]'],
      ['bell', '[data-testid="alert-bell"]'],
      ['account (failed)', '[data-testid="menu-load-failed"]'],
    ]);
  });
}

// #955 item 3 — the widest an adult's row gets: both menus failed, so the
// pencil's slot is a reload button and the avatar's is reload plus Sign out.
// Below 640 the search pill is already its 44px icon (v8 §9), so it has
// nothing left to give; the wordmark clips instead. Still one row, nothing
// over the pill, no sideways scroll, at 320.
for (const width of [320, 360]) {
  test(`#955 at ${width}px with both menus failed: the pill is its icon, still one row, no sideways scroll`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const { services, categories } = makeCategorized(2, 3);
    await mockApi(page, services, categories, 'admin');
    await page.route(/\/assets\/UserMenu-[^/]+\.js$/, (route) => route.abort());
    await page.route(/\/assets\/GearMenu-[^/]+\.js$/, (route) => route.abort());
    await page.goto('/');
    const failed = page.getByTestId('menu-load-failed');
    await expect(failed).toHaveCount(2);
    await expect(failed.nth(1).getByRole('button', { name: 'Sign out' })).toBeVisible();
    const pill = page.getByTestId('launcher-trigger');
    await expect(pill.getByTestId('launcher-trigger-hint')).toBeHidden();
    const p = (await pill.boundingBox())!;
    expect(p.width, 'the pill is its 44px icon').toBeLessThanOrEqual(44.5);
    expect(p.height).toBeGreaterThanOrEqual(44);
    await expectOneRow(page, [
      ['wordmark', '.wordmark'],
      ['search', '[data-testid="launcher-trigger"]'],
      ['pencil (failed)', '[data-testid="menu-load-failed"]:has([aria-label^="Edit dashboard"])'],
      ['bell', '[data-testid="alert-bell"]'],
      ['account (failed)', '[data-testid="menu-load-failed"]:has([aria-label^="Account menu"])'],
    ]);
    const m = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(m, 'document overflows sideways').toBeLessThanOrEqual(0);
    // Both failed slots sit right of the pill, inside the viewport.
    for (const b of await failed.all()) {
      const r = (await b.boundingBox())!;
      expect(r.x, 'a failed slot sits over the pill').toBeGreaterThanOrEqual(p.x + p.width);
      expect(r.x + r.width).toBeLessThanOrEqual(width);
    }
  });
}
