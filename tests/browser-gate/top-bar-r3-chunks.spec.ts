import { test, expect } from './fixtures';
import { mockApi, makeCategorized } from './mockApi';
import { mockKidSession } from './kidMocks';

// SPEC-design-system-v2-migration R3 (#869 review) — the header menus are lazy
// chunks: a failed load breaks only that control, the kid's placeholder is
// the real trigger's size, and leaving arranging from the Gear menu keeps
// focus on the gear.

test('a Gear menu chunk that fails to load breaks only the gear', async ({ page }) => {
  const { services, categories } = makeCategorized(2, 3);
  await mockApi(page, services, categories, 'admin');
  await page.route(/\/assets\/GearMenu-[^/]+\.js$/, (route) => route.abort());
  await page.goto('/');
  const failed = page.getByTestId('menu-load-failed');
  await expect(failed.getByRole('button', { name: "Edit dashboard didn't load. Reload the page" })).toBeVisible();
  // The gear has no Sign out of its own: that lives in the account menu.
  await expect(failed.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  // The dashboard and the account menu still work.
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  await page.getByTestId('user-menu-trigger').click();
  await expect(page.getByTestId('user-menu')).toBeVisible();
  await expect(page.getByTestId('chunk-error')).toHaveCount(0);
});

test("a kid's account placeholder is the real trigger's size, so nothing moves when it loads", async ({ page }) => {
  await mockKidSession(page, ['immich']);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\/assets\/UserMenu-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  const slot = page.getByRole('button', { name: 'Account menu' });
  await expect(slot).toBeVisible();
  await expect(slot).toContainText('Maya');
  const before = await slot.boundingBox();
  release();
  await expect(page.getByTestId('user-menu-trigger')).toBeVisible();
  const after = await page.getByTestId('user-menu-trigger').boundingBox();
  expect(Math.abs(after!.width - before!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(after!.x - before!.x)).toBeLessThanOrEqual(1);
});

test('leaving arranging from the Gear menu by keyboard puts focus back on the gear', async ({ page }) => {
  const { services, categories } = makeCategorized(2, 3);
  await mockApi(page, services, categories, 'admin');
  await page.goto('/');
  const gear = page.getByTestId('settings-gear');
  await expect(gear).toBeVisible();
  await gear.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('gear-menu')).toBeVisible();
  await page.getByTestId('gear-edit-dashboard').focus();
  await page.keyboard.press('Enter');
  await expect(gear).toHaveAttribute('data-active', 'true');
  await gear.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('gear-menu')).toBeVisible();
  await page.getByTestId('gear-edit-dashboard').focus();
  await page.keyboard.press('Enter');
  await expect(gear).not.toHaveAttribute('data-active', 'true');
  await expect(gear).toBeFocused();
});

test('an account menu chunk that fails to load still offers Sign out', async ({ page }) => {
  const { services, categories } = makeCategorized(2, 3);
  await mockApi(page, services, categories, 'admin');
  await page.route(/\/assets\/UserMenu-[^/]+\.js$/, (route) => route.abort());
  await page.goto('/');
  const failed = page.getByTestId('menu-load-failed');
  await expect(failed.getByRole('button', { name: "Account menu didn't load. Reload the page" })).toBeVisible();
  await expect(failed.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test("the gear's placeholder is the gear: same glyph, same box", async ({ page }) => {
  const { services, categories } = makeCategorized(2, 3);
  await mockApi(page, services, categories, 'admin');
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\/assets\/GearMenu-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  // SPEC-header-menus-clarity AC-001 — the placeholder shows the same pencil
  // and carries the same name as the trigger it holds the slot for.
  const slot = page.getByRole('button', { name: 'Edit dashboard' });
  await expect(slot.locator('svg.lucide-pencil')).toBeVisible();
  const before = await slot.boundingBox();
  release();
  await expect(page.getByTestId('settings-gear')).toBeVisible();
  const after = await page.getByTestId('settings-gear').boundingBox();
  expect([Math.round(after!.x), Math.round(after!.width)]).toEqual([Math.round(before!.x), Math.round(before!.width)]);
});

test('the see-through header around the bar lets clicks through to the page', async ({ page }) => {
  const { services, categories } = makeCategorized(3, 6);
  await mockApi(page, services, categories, 'admin');
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  await page.mouse.wheel(0, 400);
  const hit = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="app-header"] .glass')!.getBoundingClientRect();
    // A point in the header's top gutter, above the bar.
    const el = document.elementFromPoint(bar.left + 20, Math.max(1, bar.top - 3));
    return { inHeader: !!el?.closest('[data-testid="app-header"]'), barTop: bar.top };
  });
  expect(hit.barTop).toBeGreaterThan(3);
  expect(hit.inHeader).toBe(false);
});
