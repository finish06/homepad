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

// What the switch draws: its track color and where the thumb sits (from the
// switch's left edge). SPEC-design-system-v2-migration R7: the registry switch
// draws its track and thumb as [data-slot] spans, not ::before + a thumb span.
const drawn = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((el) => {
    const track = el.querySelector('[data-slot="switch-track"]')!;
    const thumb = el.querySelector('[data-slot="switch-thumb"]')!;
    return {
      track: getComputedStyle(track).backgroundColor,
      thumbLeft: Math.round(thumb.getBoundingClientRect().left - el.getBoundingClientRect().left),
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
      // R7 — the thumb sits where the off switch's does. The track is the
      // registry's disabled one (--muted, AC-C03), not the usable off track:
      // was `toEqual(off)` when the legacy disabled switch was the off switch
      // at 45% opacity. Either way it is never the on (--primary) track.
      // #876 review: pinned to the exact disabled track, so a tinted track
      // that could read as "on" (#777's bug) fails here.
      const muted = await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--muted)';
        document.body.append(probe);
        const c = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return c;
      });
      for (const id of ['setting-widget-weather', 'setting-health-bar']) {
        const d = await drawn(page, id);
        expect(d.thumbLeft).toBe(off.thumbLeft);
        expect(d.track).toBe(muted);
        expect(d.track).not.toBe(on.track);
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
