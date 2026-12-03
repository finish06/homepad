import { expect, type Locator, type Page } from '@playwright/test';

// SPEC-design-system-v2-migration R8 — open a registry dropdown-menu (Base UI)
// and wait until it has finished opening before an item is clicked. In full
// gate runs on a loaded machine, a click sent while the popup was still
// opening did nothing: the failure snapshots showed the menu open and the item
// never activated (the account menu's "Accounts", an adult's "Make a reset
// link", the Gear menu's "Arrange apps"). Waiting for the popup's own
// animations to finish is what a person does anyway.
async function opened(menu: Locator) {
  await expect(menu).toBeVisible();
  await menu.evaluate((n) => Promise.all(n.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => undefined));
  return menu;
}

// The account menu (R3), then one of its items by test id.
export async function chooseFromAccountMenu(page: Page, itemTestId: string) {
  await page.getByTestId('user-menu-trigger').click();
  await opened(page.getByTestId('user-menu'));
  await page.getByTestId(itemTestId).click();
}

// The Gear (Dashboard) menu (R3), then one of its items by test id.
export async function chooseFromGearMenu(page: Page, itemTestId: string) {
  await page.getByTestId('settings-gear').click();
  await opened(page.getByTestId('gear-menu'));
  await page.getByTestId(itemTestId).click();
}

// An adult's "Manage" menu in Accounts (R8).
export async function openManage(page: Page, name: string) {
  await page.getByRole('button', { name: `Manage ${name}` }).click();
  return opened(page.getByRole('menu', { name: `Manage ${name}` }));
}
