import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

// SPEC-design-system-v2-migration R9 + §3.1 (Caleb's control rule, AC-D03):
// on the sign-in card a state change never resizes a control or moves
// anything. The submit button keeps its box from rest to busy, and the Caps
// Lock hint and a one-line error each appear in a slot already reserved for
// them, so the button below does not move. Measured on the built app at the
// phone and the iPad widths (the gate's touch pointer) and on a desktop.

async function signedOut(page: Page, login: 'hang' | 'fail') {
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, json: {} }));
  await page.route('**/api/me', (route) => route.fulfill({ status: 401, json: { error: 'unauthorized' } }));
  await page.route('**/api/auth/config', (route) =>
    route.fulfill({ json: { oidcEnabled: true, registration: 'invite_only', setupNeeded: false } }),
  );
  await page.route('**/api/login', (route) =>
    // The API answers a failed sign-in with its message as plain text.
    login === 'hang' ? new Promise(() => {}) : route.fulfill({ status: 401, contentType: 'text/plain', body: 'invalid email or password' }),
  );
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await page.getByLabel('Email').fill('alex@example.com');
  await page.getByLabel('Password', { exact: true }).fill('correct horse');
}

const box = async (page: Page, name: RegExp | string) => {
  const b = await page.getByRole('button', { name, exact: typeof name === 'string' }).boundingBox();
  expect(b).not.toBeNull();
  return b!;
};

for (const width of [390, 768, 1440]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('the submit button keeps its box from rest to busy (AC-D03)', async ({ page }) => {
      await signedOut(page, 'hang');
      const rest = await box(page, 'Sign in');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('button', { name: /signing in/i }).first()).toBeVisible();
      const busy = await page.getByRole('button', { name: /signing in/i }).first().boundingBox();
      expect(busy).toEqual(rest);
    });

    test('a one-line error appears in its reserved slot: nothing below it moves (AC-D03)', async ({ page }) => {
      await signedOut(page, 'fail');
      const before = await box(page, 'Sign in');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('alert')).toHaveText('invalid email or password');
      expect(await box(page, 'Sign in')).toEqual(before);
    });

    test('the Caps Lock hint appears in its reserved line: nothing below it moves (AC-D03)', async ({ page }) => {
      await signedOut(page, 'fail');
      const before = await box(page, 'Sign in');
      const field = page.getByLabel('Password', { exact: true });
      const hint = page.locator('.auth-caps');
      // The line is there, empty, before the hint has anything to say.
      expect((await hint.boundingBox())!.height).toBeGreaterThanOrEqual(16);
      await field.focus();
      // Headless Chromium never reports the lock key, so the field gets the
      // key event a locked keyboard sends (getModifierState('CapsLock') true).
      await field.evaluate((el) =>
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'A', bubbles: true, modifierCapsLock: true } as KeyboardEventInit)),
      );
      await expect(hint).toHaveText('Caps Lock is on');
      expect(await box(page, 'Sign in')).toEqual(before);
      await page.keyboard.press('CapsLock');
    });
  });
}
