import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { mockApi, makeCategorized } from './mockApi';
import { chooseFromGearMenu } from './menus';

// SPEC-remove-tile TC-007 (#801) — real-browser gate for "Remove app". jsdom
// has no layout and no activation model, so it can't see the 44px targets or
// a Keep that morphs into Save and submits (#322). Here: the targets are 44px,
// Keep sends nothing, Remove sends one DELETE and the tile leaves, and a
// failed DELETE brings the tile back.

async function openEdit(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('app-grid-box').first()).toBeVisible();
  await chooseFromGearMenu(page, 'gear-edit-dashboard');
  await page.getByRole('button', { name: 'Edit tile: Service 2' }).click();
  await expect(page.getByTestId('tile-edit-modal')).toBeVisible();
}

async function heightOf(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  if (!box) throw new Error(`${testId} has no box`);
  return box.height;
}

function record(page: Page, status: number) {
  const calls: string[] = [];
  return {
    calls,
    install: () =>
      page.route('**/api/services/*', async (route) => {
        const m = route.request().method();
        if (m === 'DELETE' || m === 'PATCH') {
          calls.push(`${m} ${new URL(route.request().url()).pathname}`);
          await route.fulfill({ status: m === 'DELETE' ? status : 200, body: '' });
          return;
        }
        await route.fallback();
      }),
  };
}

for (const width of [1440, 390]) {
  test(`Remove app: 44px targets, Keep sends nothing, Remove sends one DELETE (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { services, categories } = makeCategorized(1, 3);
    await mockApi(page, services, categories, 'admin');
    const rec = record(page, 204);
    await rec.install();
    await openEdit(page);

    expect(await heightOf(page, 'tile-remove')).toBeGreaterThanOrEqual(44);
    await page.getByTestId('tile-remove').click();
    const strip = page.getByRole('alertdialog', { name: 'Remove Service 2' });
    await expect(strip).toBeVisible();
    await expect(page.getByTestId('tile-remove-keep')).toBeFocused();
    expect(await heightOf(page, 'tile-remove-keep')).toBeGreaterThanOrEqual(44);
    expect(await heightOf(page, 'tile-remove-yes')).toBeGreaterThanOrEqual(44);

    // Keep: back in the dialog, nothing sent (no #322 morph into Save).
    await page.getByTestId('tile-remove-keep').click();
    await expect(strip).toHaveCount(0);
    await expect(page.getByTestId('tile-edit-modal')).toBeVisible();
    await expect(page.getByTestId('tile-remove')).toBeFocused();
    expect(rec.calls).toEqual([]);

    // Remove: the dialog closes, the tile leaves, one DELETE.
    await page.getByTestId('tile-remove').click();
    await page.getByTestId('tile-remove-yes').click();
    await expect(page.getByTestId('tile-edit-modal')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit tile: Service 2' })).toHaveCount(0);
    await expect(page.getByTestId('tile-toast')).toHaveText('Service 2 removed.');
    expect(rec.calls).toEqual(['DELETE /api/services/svc-2']);
    await expect(page.getByRole('button', { name: 'Edit tile: Service 3' })).toBeFocused();
  });
}

test('Remove app: a failed DELETE puts the tile back and says so', async ({ page }) => {
  const { services, categories } = makeCategorized(1, 3);
  await mockApi(page, services, categories, 'admin');
  const rec = record(page, 500);
  await rec.install();
  await openEdit(page);

  await page.getByTestId('tile-remove').click();
  await page.getByTestId('tile-remove-yes').click();
  await expect(page.getByTestId('tile-toast')).toHaveText("Couldn't remove Service 2. It's back on the dashboard.");
  const pencil = page.getByRole('button', { name: 'Edit tile: Service 2' });
  await expect(pencil).toBeVisible();
  await expect(pencil).toBeFocused();
  expect(rec.calls).toEqual(['DELETE /api/services/svc-2']);
});
