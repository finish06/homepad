import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { defaultAccounts, mockAdminAccounts, type MockAccount } from './kidMocks';
import { animationsDone, chooseFromAccountMenu } from './menus';

// #897's browser gate (accounts-reset-link, "second in the menu"): Escape on
// Jo's Manage menu, then a tap on Pat's Manage. The tap focused Pat's button
// and opened Pat's menu; before Pat's menu had taken focus, Jo's menu finished
// its exit animation and, asked to return focus on Escape, pulled it from
// Pat's button back to Jo's, and Pat's menu closed at once. It needs Jo's exit
// to end in the few milliseconds between the two, so it showed only on a loaded
// runner. A closing menu now returns focus only while it still owns it
// (src/components/local/menu-focus.ts).
//
// The core is tested deterministically: the closing menu's exit is stretched
// to 1s (test-only CSS), and focus moves to Pat's button while Jo's menu is
// still closing, exactly the state the failing run was in. Before the fix,
// Jo's close took focus back.

const JO: MockAccount = { id: 'u-jo', name: 'Jo', role: 'member', lastSeenAt: null, email: 'jo@example.com', avatarColor: '', hasPassword: true };
const PAT: MockAccount = { id: 'u-pat', name: 'Pat', role: 'member', lastSeenAt: null, email: 'pat@example.com', avatarColor: '', hasPassword: false };

const SLOW_EXIT = '[data-slot="dropdown-menu-content"][data-ending-style] { transition-duration: 1000ms !important; }';

async function openAccounts(page: Page) {
  const [caleb, , maya] = defaultAccounts().accounts;
  await page.setViewportSize({ width: 820, height: 1180 });
  await mockAdminAccounts(page, { accounts: [caleb, JO, PAT, maya] });
  await page.goto('/');
  await chooseFromAccountMenu(page, 'menu-accounts');
  await expect(page.getByTestId('account-row')).toHaveCount(4);
  await page.addStyleTag({ content: SLOW_EXIT });
}

const nextFrames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

async function openThenEscape(page: Page, name: string) {
  await page.getByRole('button', { name: `Manage ${name}` }).click();
  const menu = page.getByRole('menu', { name: `Manage ${name}` });
  await expect(menu).toBeVisible();
  await animationsDone(page);
  await page.keyboard.press('Escape');
  // Still on its way out (1s).
  await expect(menu).toHaveAttribute('data-closed', '');
  return menu;
}

test("a closing menu doesn't take focus back from the next Manage button, which then opens and stays open", async ({ page }) => {
  await openAccounts(page);
  const jo = await openThenEscape(page, 'Jo');
  const pat = page.getByRole('button', { name: 'Manage Pat' });
  await pat.focus();
  await expect(jo).toHaveCount(0);
  await nextFrames(page);
  await expect(pat, "Jo's menu finishing its exit leaves focus on Pat's button").toBeFocused();
  // And Pat's menu, opened now, stays open past the end of everything.
  await page.keyboard.press('Enter');
  const patMenu = page.getByRole('menu', { name: 'Manage Pat' });
  await expect(patMenu).toBeVisible();
  await animationsDone(page);
  await nextFrames(page);
  await expect(patMenu).toBeVisible();
  // A plain Escape still hands focus back to its own trigger (AC-B02).
  await page.keyboard.press('Escape');
  await expect(patMenu).toHaveCount(0);
  await nextFrames(page);
  await expect(pat).toBeFocused();
});

test("Escape, a tap on the next Manage, Escape again: the first menu's late close leaves focus to the second", async ({ page }) => {
  await openAccounts(page);
  await openThenEscape(page, 'Jo');
  // Jo's menu is still closing for ~1s; open and close Pat's inside that time.
  await page.getByRole('button', { name: 'Manage Pat' }).click();
  const patMenu = page.getByRole('menu', { name: 'Manage Pat' });
  await expect(patMenu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await nextFrames(page);
  await expect(page.getByRole('button', { name: 'Manage Pat' })).toBeFocused();
});

// #898 review: the Gear menu also asks for focus back when its item ends
// arranging (Done unmounts). That path is held to the same rule: if the person
// has opened the account menu before the Gear menu finished closing, the
// account menu keeps focus and stays open.
test('leaving arranging from the Gear menu, then opening the account menu: the account menu stays open', async ({ page }) => {
  const { mockApi, makeCategorized } = await import('./mockApi');
  const { services, categories } = makeCategorized(2, 3);
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, services, categories, 'admin');
  await page.goto('/');
  await page.getByTestId('settings-gear').click();
  await page.getByTestId('gear-edit-dashboard').click();
  await expect(page.getByTestId('gear-menu')).toHaveCount(0);
  await animationsDone(page);
  await page.addStyleTag({ content: SLOW_EXIT });
  // Leave arranging from the menu; the Gear menu now takes 1s to close.
  await page.getByTestId('settings-gear').click();
  await expect(page.getByTestId('gear-menu')).toBeVisible();
  await animationsDone(page);
  await page.getByTestId('gear-edit-dashboard').click();
  await expect(page.getByTestId('gear-menu')).toHaveAttribute('data-closed', '');
  await page.getByTestId('user-menu-trigger').click();
  const account = page.getByTestId('user-menu');
  await expect(account).toBeVisible();
  await expect(page.getByTestId('gear-menu')).toHaveCount(0);
  await nextFrames(page);
  await expect(account, "the Gear menu's late close leaves the account menu open").toBeVisible();
  expect(await account.evaluate((m) => m.contains(document.activeElement))).toBe(true);
});
