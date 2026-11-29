import { test, expect } from './fixtures';
import { mockApi, makeCategorized } from './mockApi';

// #801 — real-browser gate for "Remove tile" in the tile edit dialog. jsdom has
// no layout or activation model, so this checks what only Chromium can: the
// Remove button and its confirm are ≥44px tall on a touch viewport, the confirm
// strip's buttons never morph into Save (the #322 lesson — no PATCH fires), and
// confirming sends exactly one DELETE and the tile leaves the grid.

async function openEdit(page: import('@playwright/test').Page) {
  await page.goto('/');
  await expect(page.getByTestId('app-grid-box').first()).toBeVisible();
  await page.getByTestId('settings-gear').click();
  await page.getByTestId('gear-edit-dashboard').click();
  await page.getByTestId('tile-edit').first().click();
  await expect(page.getByTestId('tile-edit-modal')).toBeVisible();
}

test.describe('#801 — remove a tile', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('AC-4 — Remove and its confirm buttons are ≥44px tall on touch', async ({ page }) => {
    const { services, categories } = makeCategorized(1, 2);
    await mockApi(page, services, categories, 'admin');
    await openEdit(page);
    const remove = page.getByTestId('tile-remove');
    await expect(remove).toBeVisible();
    expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await remove.tap();
    for (const id of ['tile-remove-no', 'tile-remove-yes']) {
      const b = page.getByTestId(id);
      await expect(b).toBeVisible();
      expect((await b.boundingBox())!.height, id).toBeGreaterThanOrEqual(44);
    }
  });

  test('AC-1/AC-2 — Keep saves nothing; Remove tile DELETEs once and drops the tile', async ({ page }) => {
    const { services, categories } = makeCategorized(1, 2);
    await mockApi(page, services, categories, 'admin');
    const patches: string[] = [];
    const deletes: string[] = [];
    await page.route('**/api/services/*', async (route) => {
      const req = route.request();
      if (req.method() === 'PATCH') {
        patches.push(req.url());
        await route.fulfill({ status: 200, json: services[0] });
        return;
      }
      if (req.method() === 'DELETE') {
        deletes.push(req.url());
        await route.fulfill({ status: 204, body: '' });
        return;
      }
      await route.fallback();
    });
    await openEdit(page);
    const name = services[0].name;
    await expect(page.getByTestId('tile-edit-subtitle')).toContainText(name);

    await page.getByTestId('tile-remove').click();
    await expect(page.getByTestId('tile-remove-confirm')).toContainText(
      `Delete ${name} for everyone in the household? This removes it from every dashboard.`,
    );
    await expect(page.getByTestId('tile-remove-no')).toBeFocused();
    await page.getByTestId('tile-remove-no').click();
    await expect(page.getByTestId('tile-remove-confirm')).toHaveCount(0);
    await expect(page.getByTestId('tile-edit-modal')).toBeVisible();
    expect(deletes).toEqual([]);

    await page.getByTestId('tile-remove').click();
    await page.getByTestId('tile-remove-yes').click();
    await expect(page.getByTestId('tile-edit-modal')).toHaveCount(0);
    await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(0);
    expect(deletes).toHaveLength(1);
    expect(deletes[0]).toContain(`/api/services/${services[0].id}`);
    expect(patches, 'remove must never save the tile').toEqual([]);
    // Review fix — focus lands on a real control after the removal, not <body>.
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });
});
