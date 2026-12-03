import { test, expect } from './fixtures';
import type { Locator, Page } from '@playwright/test';
import { mockApi, makeStatusTiles } from './mockApi';

// SPEC-design-system-v2-migration R10 — overlays, toasts and states on v2, in a
// real browser (jsdom has no layout, hover or paint). Caleb's control rule:
// one shape per control, the selected state recolours the whole control, and
// nothing moves when a state changes. Measured here: the ⌘K row selection and
// a toast's pause. Plus the alert history's focus return on the registry
// dialog, and the launcher's keyboard hints off on a coarse pointer.

type Box = { x: number; y: number; width: number; height: number };

// Every box in `root`'s subtree (the root first), in document order. The ⏎
// key itself is left out: it is the one part that moves rows, by design, into
// a slot each row keeps for it (the slot is measured).
async function boxes(root: Locator): Promise<Box[]> {
  return root.evaluate((el) =>
    [el, ...Array.from(el.querySelectorAll('*'))]
      .filter((n) => !n.closest('[data-slot="kbd-group"]'))
      .map((n) => {
        const r = n.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
  );
}

function expectSameBoxes(after: Box[], before: Box[], what: string) {
  expect(after.length, `${what}: same parts`).toBe(before.length);
  after.forEach((b, i) => {
    for (const k of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(b[k] - before[i][k]), `${what}: part ${i} ${k}`).toBeLessThanOrEqual(0.5);
    }
  });
}

// Wait for every running animation and transition under `root` to finish.
async function settled(root: Locator) {
  await root.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
}

async function openLauncher(page: Page) {
  const { services, categories } = makeStatusTiles(['UP', 'DOWN', 'DEGRADED', 'NOT_MONITORED']);
  await mockApi(page, services, categories, 'admin');
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  await page.getByTestId('launcher-trigger').click();
  await expect(page.getByTestId('launcher-input')).toBeFocused();
  const rows = page.getByTestId('launcher-result');
  await expect(rows).toHaveCount(4);
  await settled(page.getByTestId('launcher-modal'));
  return rows;
}

// The gate's project sets hasTouch (a coarse pointer, where the ⏎ hints are
// hidden); the desktop launcher is a fine pointer.
test.describe('on a fine pointer', () => {
  test.use({ hasTouch: false });

  test('⌘K: moving the selection recolours the whole row and moves nothing', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const rows = await openLauncher(page);
    const results = page.getByTestId('launcher-results');
    await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'true');

    const before = await boxes(results);
    const bg = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
    const fg = (l: Locator) => l.evaluate((el) => getComputedStyle(el).color);
    const idleBg = await bg(rows.nth(1));
    const idleCategory = await fg(rows.nth(1).getByTestId('launcher-result-category'));

    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'false');
    await settled(results);

    // The ⏎ key moved rows inside slots every row reserves: no part moved.
    expectSameBoxes(await boxes(results), before, 'launcher results');
    await expect(rows.nth(1).getByTestId('launcher-enter-hint')).toBeVisible();
    await expect(rows.nth(0).getByTestId('launcher-enter-hint')).toHaveCount(0);

    // The whole row recolours: its ground, and its secondary text with it.
    expect(await bg(rows.nth(1))).not.toBe(idleBg);
    expect(await bg(rows.nth(0))).toBe(idleBg);
    const selectedCategory = await fg(rows.nth(1).getByTestId('launcher-result-category'));
    expect(selectedCategory).not.toBe(idleCategory);
    expect(selectedCategory).toBe(await fg(rows.nth(1).getByTestId('launcher-result-name')));
  });

  test('⌘K: the highlight follows a moving pointer, so only one row is ever highlighted', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const rows = await openLauncher(page);
    const box = (await rows.nth(2).boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.mouse.move(box.x + 30, box.y + box.height / 2);
    await expect(rows.nth(2)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-testid="launcher-result"][aria-selected="true"]')).toHaveCount(1);
    // The keyboard carries on from there.
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(3)).toHaveAttribute('aria-selected', 'true');
  });
});

test.describe('on a coarse pointer', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 820, height: 1180 },
  });
  test('⌘K: the keyboard hints are hidden (no keys to press them on)', async ({ page }) => {
    await openLauncher(page);
    await expect(page.getByTestId('launcher-footer')).toBeHidden();
    await expect(page.getByTestId('launcher-enter-hint')).toBeHidden();
  });
});

// Tiles that flip UP → DOWN on the first manual refresh (as ui-quick-wins-725).
async function bootWithFlip(page: Page) {
  const { services, categories } = makeStatusTiles(['UP']);
  await mockApi(page, services, categories, 'admin');
  let flipped = false;
  await page.route('**/api/status/refresh', async (route) => {
    flipped = true;
    await route.fulfill({ json: { as_of: '2026-11-25T10:00:01Z' } });
  });
  await page.route('**/api/services', (route) =>
    route.fulfill({
      json: {
        services: services.map((s) => ({
          ...s,
          status: flipped ? 'DOWN' : 'UP',
        })),
      },
    }),
  );
  await page.goto('/');
  await expect(page.getByTestId('status-last-updated')).toBeVisible();
}

test('toast: pausing on hover and focus moves nothing in it', async ({ page }) => {
  await page.clock.install();
  await bootWithFlip(page);
  await page.getByTestId('status-last-updated').click();
  const toast = page.getByTestId('toast');
  await expect(toast).toHaveCount(1);
  await page.mouse.move(0, 0);
  await expect(toast).toHaveAttribute('data-paused', 'false');
  await settled(toast); // past the enter transition
  const before = await boxes(toast);

  await toast.hover();
  await expect(toast).toHaveAttribute('data-paused', 'true');
  expectSameBoxes(await boxes(toast), before, 'hovered toast');

  await toast.getByTestId('toast-dismiss').focus();
  await page.mouse.move(0, 0);
  await expect(toast).toHaveAttribute('data-paused', 'true');
  expectSameBoxes(await boxes(toast), before, 'focused toast');

  // The status glyph is the shape and --danger, not only colour.
  await expect(toast.getByTestId('toast-glyph')).toHaveAttribute('data-tone', 'danger');
});

test('alert history: the registry dialog takes focus, and Escape hands it back to the bell', async ({ page }) => {
  await mockApi(page, undefined, [], 'admin');
  await page.goto('/');
  const bell = page.getByTestId('alert-bell');
  await bell.click();
  const dialog = page.getByRole('dialog', { name: 'Alert History' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toBeFocused();
  await expect(dialog.getByTestId('alert-empty')).toHaveText('No alerts yet. Status changes will appear here while this page is open.');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(bell).toBeFocused();

  // A press on the bell while it is open closes it (the bell is a toggle,
  // behind the veil the press lands on the dialog's outside).
  await bell.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 300);
  await expect(dialog).toHaveCount(0);
});
