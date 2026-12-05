import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { BACKUP_FILE, mockTransfer } from './transferMocks';
import { chooseFromAccountMenu } from './menus';

// #883 — the backup/restore danger buttons (Discard, Replace) have their own
// hover: the fill darkens from --destructive, and nothing moves or changes
// size (Caleb's control rule, spec §3.1). Before, the shared indigo hover
// either painted over the red or (with a :not() patch) the red never changed.

async function settled(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

async function openRestore(page: Page, scheme: 'light' | 'dark') {
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.emulateMedia({ colorScheme: scheme });
  await mockTransfer(page);
  await page.goto('/');
  await expect
    .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
    .toBe(scheme === 'dark');
  await chooseFromAccountMenu(page, 'menu-admin-settings');
  const section = page.getByTestId('settings-backup');
  await section.scrollIntoViewIfNeeded();
  await section.getByRole('button', { name: 'Restore from file…' }).click();
  const dialog = page.getByRole('dialog', { name: /Restore from backup/ });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Backup file').setInputFiles({
    name: 'homepad-backup-2026-11-07.json',
    mimeType: 'application/json',
    buffer: Buffer.from(BACKUP_FILE),
  });
  await expect(dialog.getByTestId('restore-file-meta')).toContainText('7 Nov 2026');
  return dialog;
}

// Any CSS colour as [r, g, b], read back through a 1px canvas (computed
// colours may be oklch()).
const toRgb = (page: Page, colour: string) =>
  page.evaluate((col) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = col;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b] as [number, number, number];
  }, colour);
// WCAG relative luminance (linearised sRGB), so "darker" means darker to the eye.
const luminance = (rgb: [number, number, number]) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const look = (el: Locator) =>
  el.evaluate((n) => {
    const r = n.getBoundingClientRect();
    const s = getComputedStyle(n);
    return { box: [r.x, r.y, r.width, r.height], bg: s.backgroundColor, fg: s.color, transform: s.transform };
  });

async function expectHoverDarkensInPlace(page: Page, button: Locator, what: string) {
  await settled(page);
  await page.mouse.move(0, 0);
  const rest = await look(button);
  await button.hover();
  await expect.poll(async () => (await look(button)).bg, { message: `${what}: the fill changes on hover` }).not.toBe(rest.bg);
  await settled(page);
  const hover = await look(button);
  expect(hover.box, `${what}: the box stays where it was, the same size`).toEqual(rest.box);
  expect(hover.transform, `${what}: nothing moves`).toBe(rest.transform);
  expect(hover.fg, `${what}: the ink stays white`).toBe(rest.fg);
  // Darker, and still red (not the indigo of the shared .library-add hover).
  const [restRgb, hoverRgb] = [await toRgb(page, rest.bg), await toRgb(page, hover.bg)];
  expect(luminance(hoverRgb), `${what}: the hover fill is darker`).toBeLessThan(luminance(restRgb));
  // Red: the red channel leads both others (not indigo, not magenta).
  expect(hoverRgb[0], `${what}: the hover stays red`).toBeGreaterThan(Math.max(hoverRgb[1], hoverRgb[2]) * 1.5);
}

for (const scheme of ['light', 'dark'] as const) {
  test(`#883: Discard darkens on hover and keeps its box — ${scheme}`, async ({ page }) => {
    const dialog = await openRestore(page, scheme);
    await page.keyboard.press('Escape');
    const strip = dialog.getByRole('group', { name: 'Discard this restore?' });
    await expect(strip).toBeVisible();
    await expectHoverDarkensInPlace(page, strip.getByRole('button', { name: 'Discard' }), 'Discard');
  });

  test(`#883: Replace darkens on hover and keeps its box — ${scheme}`, async ({ page }) => {
    const dialog = await openRestore(page, scheme);
    await dialog.getByRole('radio', { name: /Replace/ }).check();
    await dialog.getByRole('button', { name: 'Preview' }).click();
    await expect(page.getByRole('heading', { name: 'Restore from backup, step 2 of 3' })).toBeFocused();
    const replace = dialog.getByRole('button', { name: 'Replace', exact: true });
    // Disabled until REPLACE is typed: hovering it then changes nothing (#892 review).
    await expect(replace).toBeDisabled();
    await settled(page);
    await page.mouse.move(0, 0);
    const disabledRest = await look(replace);
    await replace.hover({ force: true });
    await page.waitForTimeout(300);
    expect(await look(replace), 'Replace: a disabled button does not react to hover').toEqual(disabledRest);
    await dialog.getByLabel('Type REPLACE to confirm').fill('REPLACE');
    await expect(replace).toBeEnabled();
    await expectHoverDarkensInPlace(page, replace, 'Replace');
  });
}
