import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { INFO_ON, mockWidgets } from './widgetMocks';

// #777 (Kare, design review of #770) — My settings → Widgets in a real
// browser, where jsdom can't see what a switch draws:
//   - a switch that can't be used (household off, or Counts and meter while
//     Health is hidden) is drawn in the off position, in light and dark, while
//     aria-checked keeps the person's choice;
//   - a failed save says "Couldn’t save — try again." instead of the switch
//     flipping back with no word.

const WEATHER_OFF = { ...INFO_ON, weather: { ...INFO_ON.weather, enabled: false } };

async function openMySettings(page: Page) {
  await page.setViewportSize({ width: 1024, height: 900 });
  // No 150ms track/thumb transitions, so computed styles are final at once.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  await page.getByTestId('user-menu-trigger').click();
  await page.getByTestId('menu-my-settings').click();
  await expect(page.getByTestId('settings-widget-prefs')).toBeVisible();
}

// What the switch draws: its track color and where the thumb sits.
const drawn = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((el) => {
    const thumb = el.querySelector('.settings-switch-thumb')!;
    return {
      track: getComputedStyle(el, '::before').backgroundColor,
      thumbLeft: getComputedStyle(thumb).left,
    };
  });

test.describe('My settings → Widgets (#777)', () => {
  for (const dark of [false, true]) {
    test(`${dark ? 'dark' : 'light'}: a switch that can't be used is drawn off`, async ({ page }, testInfo) => {
      await mockWidgets(page, { info: WEATHER_OFF, hiddenWidgets: ['health'] });
      await openMySettings(page);
      if (dark) await page.evaluate(() => document.documentElement.classList.add('dark'));

      const weather = page.getByTestId('setting-widget-weather');
      await expect(weather).toBeDisabled();
      await expect(weather).toHaveAttribute('aria-checked', 'true');
      await expect(weather).toHaveAccessibleDescription(
        'Off for everyone. Your choice is kept for when an admin turns it on.',
      );
      const details = page.getByTestId('setting-health-bar');
      await expect(details).toBeDisabled();
      await expect(details).toHaveAttribute('aria-checked', 'true');
      await expect(details).toHaveAccessibleDescription('Turn on Health to choose this.');

      // An off switch the person can use (Health, hidden) is the reference.
      const off = await drawn(page, 'setting-widget-health');
      const on = await drawn(page, 'setting-widget-clock');
      expect(on.thumbLeft).not.toBe(off.thumbLeft);
      for (const id of ['setting-widget-weather', 'setting-health-bar']) {
        expect(await drawn(page, id)).toEqual(off);
      }

      await page.getByTestId('settings-widget-prefs').screenshot({
        path: testInfo.outputPath(`widget-prefs-${dark ? 'dark' : 'light'}.png`),
      });
    });
  }

  test('a failed save says so, and the switch goes back', async ({ page }, testInfo) => {
    await mockWidgets(page, { info: INFO_ON, hiddenWidgets: [] });
    // Registered later, so it is tried first: refuse the save, pass the rest on.
    await page.route('**/api/me', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' })
        : route.fallback(),
    );
    await openMySettings(page);
    const status = page.getByTestId('widget-prefs-status');
    await expect(status).toHaveText('');

    await page.getByTestId('setting-widget-clock').click();
    await expect(status).toHaveText('Couldn’t save — try again.');
    await expect(status).toHaveAttribute('role', 'status');
    await expect(page.getByTestId('setting-widget-clock')).toHaveAttribute('aria-checked', 'true');
    await expect(status).toBeVisible();
    await page.getByTestId('settings-widget-prefs').screenshot({ path: testInfo.outputPath('widget-prefs-failed.png') });
  });
});
