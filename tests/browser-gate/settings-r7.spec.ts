import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { INFO_ON, mockWidgets } from './widgetMocks';

// SPEC-design-system-v2-migration R7 — My settings on registry and local v2
// parts, checked against Caleb's control rule (spec §3.1):
//   AC-D01 one shape per control: no badge or pill inside a button, switch or
//          segment;
//   AC-D02 selected recolours the whole control;
//   AC-D03 no movement: a state change never resizes a control or moves
//          another.
// And the touch floor: on a coarse pointer every switch and segment radio is
// at least 44×44 (theme-base's floor lifts the registry `h-9` / `h-5`).

const box = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
  });

const fill = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, fg: s.color };
  });

async function openMySettings(page: Page, width = 1024) {
  await page.setViewportSize({ width, height: 900 });
  // Transitions off, so computed colours are final at once.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  await page.getByTestId('user-menu-trigger').click();
  await page.getByTestId('menu-my-settings').click();
  await expect(page.getByTestId('settings-personal')).toBeVisible();
}

const DENSITY = ['density-large', 'density-compact', 'density-list'];

test.describe('My settings — the v2 controls (R7)', () => {
  test.beforeEach(async ({ page }) => {
    await mockWidgets(page, { info: INFO_ON, hiddenWidgets: [] });
    await openMySettings(page);
  });

  test('AC-D02/AC-D03: choosing a density recolours the whole radio and moves nothing', async ({ page }) => {
    const ids = ['density-toggle', ...DENSITY];
    const before = await Promise.all(ids.map((id) => box(page, id)));
    const restFill = await fill(page, 'density-list');
    const selectedFill = await fill(page, 'density-compact');
    await expect(page.getByTestId('density-compact')).toHaveAttribute('aria-checked', 'true');

    await page.getByTestId('density-list').click();
    await expect(page.getByTestId('density-list')).toHaveAttribute('aria-checked', 'true');
    expect(await Promise.all(ids.map((id) => box(page, id)))).toEqual(before);
    // The whole box changes fill and text, to the colours the selected one had.
    expect(await fill(page, 'density-list')).toEqual(selectedFill);
    expect(await fill(page, 'density-compact')).toEqual(restFill);
    expect(selectedFill.bg).not.toBe(restFill.bg);
    expect(selectedFill.fg).not.toBe(restFill.fg);
  });

  test('AC-SG03: one Tab stop; the arrows select and wrap, focus following', async ({ page }) => {
    await page.getByTestId('density-compact').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('density-list')).toBeFocused();
    await expect(page.getByTestId('density-list')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('density-large')).toBeFocused();
    await expect(page.getByTestId('density-large')).toHaveAttribute('aria-checked', 'true');
    const tabbable = await page.getByTestId('density-toggle').evaluate(
      (g) => [...g.querySelectorAll('[role="radio"]')].filter((r) => (r as HTMLElement).tabIndex >= 0).length,
    );
    expect(tabbable).toBe(1);
  });

  test('AC-D03: flipping a switch moves nothing in its row', async ({ page }) => {
    const row = page.getByTestId('setting-widget-clock').locator('xpath=ancestor::div[contains(@class,"settings-kv-row")][1]');
    const rowBox = async () => row.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    });
    const before = [await box(page, 'setting-widget-clock'), await rowBox()];
    await expect(page.getByTestId('setting-widget-clock')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('setting-widget-clock').click();
    await expect(page.getByTestId('setting-widget-clock')).toHaveAttribute('aria-checked', 'false');
    expect([await box(page, 'setting-widget-clock'), await rowBox()]).toEqual(before);
  });

  test('AC-D01: no badge or pill sits inside a button, switch or radio', async ({ page }) => {
    const nested = await page.getByTestId('settings-panel').evaluate((panel) =>
      [...panel.querySelectorAll('button, [role="switch"], [role="radio"]')]
        .filter((c) => c.querySelector('[data-slot="badge"], [class*="pill"], [class*="chip"]'))
        .map((c) => c.outerHTML.slice(0, 80)),
    );
    expect(nested).toEqual([]);
  });
});

test.describe('My settings — touch targets on a coarse pointer (R7)', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const width of [390, 768]) {
    test(`${width}: every switch and density radio is at least 44×44`, async ({ page }) => {
      await mockWidgets(page, { info: INFO_ON, hiddenWidgets: [] });
      await openMySettings(page, width);
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      const small = await page.getByTestId('settings-panel').evaluate((panel) =>
        [...panel.querySelectorAll('[role="switch"], [role="radio"]')]
          .map((el) => ({ id: el.getAttribute('data-testid') ?? el.getAttribute('aria-label'), r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width < 44 || r.height < 44)
          .map(({ id, r }) => `${id} ${Math.round(r.width)}×${Math.round(r.height)}`),
      );
      expect(small).toEqual([]);
    });
  }
});
