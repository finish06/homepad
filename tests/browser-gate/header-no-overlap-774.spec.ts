import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { INFO_OFF, INFO_ON, mockWidgets } from './widgetMocks';

// #774 — at 768 (iPad portrait) the "Updated just now" button sat 38px under
// the search pill when web search was on ("Search apps and the web" is a wide
// pill). The two sides of the header flexed equally to centre the pill, and
// the right-hand cluster overflowed its share leftwards, under the pill.
//
// The rule, for every width with the full header (≥640) and both pill labels:
// no two header controls overlap, and each stays inside the header row. The
// "Updated" button stays: on an iPad it is the refresh control.

const CONTROLS = [
  ['wordmark', '.wordmark'],
  ['search', '[data-testid="launcher-trigger"]'],
  ['updated', '[data-testid="status-last-updated"]'],
  ['gear', '[data-testid="settings-gear"]'],
  ['bell', '[data-testid="alert-bell"]'],
  ['avatar', '[data-testid="user-menu-trigger"]'],
] as const;

async function boxes(page: Page) {
  const out: { name: string; x: number; right: number }[] = [];
  for (const [name, sel] of CONTROLS) {
    const b = await page.locator(`header ${sel}`).first().boundingBox();
    expect(b, `${name} is rendered`).not.toBeNull();
    out.push({ name, x: b!.x, right: b!.x + b!.width });
  }
  return out;
}

for (const [label, info] of [
  ['web search on', INFO_ON],
  ['web search off', INFO_OFF],
] as const) {
  for (const width of [640, 768, 820, 1024, 1180]) {
    test(`${width}px, ${label}: no header control overlaps another`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1024 });
      await mockWidgets(page, { role: 'admin', info });
      await page.goto('/');
      await expect(page.getByTestId('status-last-updated')).toBeVisible();
      if (info === INFO_ON) await expect(page.getByText('Search apps and the web')).toBeAttached();

      const row = (await page.locator('header > div').first().boundingBox())!;
      const b = await boxes(page);
      for (let i = 0; i < b.length; i++) {
        expect(b[i].x, `${b[i].name} starts inside the header row`).toBeGreaterThanOrEqual(row.x - 0.5);
        expect(b[i].right, `${b[i].name} ends inside the header row`).toBeLessThanOrEqual(row.x + row.width + 0.5);
        if (i > 0) {
          expect(
            b[i].x - b[i - 1].right,
            `${b[i - 1].name} and ${b[i].name} overlap by ${Math.round(b[i - 1].right - b[i].x)}px`,
          ).toBeGreaterThanOrEqual(0);
        }
      }
    });
  }
}
