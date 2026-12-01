import { test, expect } from './fixtures';
import { INFO_OFF, downFor, mockWidgets } from '../browser-gate/widgetMocks';

// SPEC-health-triage TC-026 (US-3) — the outage journey against the built app
// with the API mocked: two services down, "Show only these" shows just them,
// both recover on a poll, and the full grid comes back with the words said.
// Both projects in playwright.config.ts: desktop 1440 and iPhone 13.

test('TC-026 — two down, show only these, both recover, full grid again', async ({ page }) => {
  const mock = await mockWidgets(page, {
    role: 'admin',
    density: 'compact',
    info: INFO_OFF,
    services: (list) =>
      list.map((s) => (s.id === 'sonarr' ? { ...s, ...downFor(6) } : s.id === 'vault' ? { ...s, ...downFor(14) } : s)),
  });
  await page.goto('/');
  const tiles = page.locator('[data-testid="app-grid"] .app-grid-tool-wrap');
  await expect(tiles).toHaveCount(6);
  await expect(page.getByTestId('health-headline')).toHaveText('2 services need attention');
  await expect(page.getByRole('button', { name: 'Go to Sonarr, down for 6 minutes' })).toBeVisible();
  // #816 / §4.1 — the chip cap follows the width: 1 named chip at 480px and
  // below (iPhone 13, 390), so the older outage goes under "+1 more"; the
  // desktop project (1440, cap 3) names both.
  const chips = page.getByTestId('health-attention-chip');
  if ((page.viewportSize()?.width ?? 1440) <= 480) {
    await expect(chips).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Go to Vault, down for 14 minutes' })).toHaveCount(0);
    await expect(page.getByTestId('health-attention-more')).toHaveText('+1 more');
  } else {
    await expect(chips).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Go to Vault, down for 14 minutes' })).toBeVisible();
    await expect(page.getByTestId('health-attention-more')).toHaveCount(0);
  }

  await page.getByTestId('health-attention-only').click();
  await expect(page.getByTestId('attention-filter-banner')).toHaveText(/Showing only apps that need attention\./);
  await expect(tiles).toHaveCount(2);
  await expect(page.locator('[data-testid="app-grid"] [data-service-id="sonarr"]')).toBeVisible();
  await expect(page.locator('[data-testid="app-grid"] [data-service-id="vault"]')).toBeVisible();

  // Both recover; the next poll (a return to the tab) brings it in.
  mock.setServices((list) => list.map((s) => ({ ...s, status: 'UP', uptimeChecks: [] })));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByTestId('health-headline')).toHaveText('All systems operational');
  await expect(tiles).toHaveCount(6);
  await expect(page.getByTestId('attention-filter-banner')).toHaveCount(0);
  await expect(page.getByTestId('attention-filter-announce')).toHaveText('Everything is back up. Showing all apps.');
});
