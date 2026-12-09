import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockApi, makeCategorized } from './mockApi';
import { animationsDone, chooseFromGearMenu } from './menus';
import { mockKidSession } from './kidMocks';

// SPEC-edit-mode-controls §6.3, AC-045 — the screenshot checkpoints, light and
// dark, at 390 and 1440, each with an axe run on the page as drawn: no serious
// or critical violation and no color-contrast one. The images go to
// tests/screenshots/edit-mode-controls/ (not committed: they are regenerated
// by every run) for a person to look at; the §6.3 names are among them
// (step-01-arrange-1440-light, step-02-menu-1440-dark, …).
//
// Classic scrollbars, as in the layout checks (#518).
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const OUT = resolve(process.cwd(), 'tests/screenshots/edit-mode-controls');
mkdirSync(OUT, { recursive: true });

async function axeIssues(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: resolve(process.cwd(), 'node_modules/axe-core/axe.min.js') });
  return page.evaluate(async () => {
    const axe = (window as unknown as {
      axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; impact: string; nodes: { html: string }[] }[] }> };
    }).axe;
    // Base UI's focus guards (an open menu's invisible aria-hidden spans with
    // tabindex 0) are left out: they hand focus straight back into the menu or
    // its trigger when reached, which is what keeps Tab working, and they are
    // the registry menu's, the same under the Gear menu.
    const r = await axe.run(
      { exclude: [['[data-base-ui-focus-guard]']] },
      { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } },
    );
    return r.violations
      .filter((v) => v.id === 'color-contrast' || v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`);
  });
}

async function shot(page: Page, name: string) {
  await animationsDone(page);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  expect(await axeIssues(page), `axe on ${name}`).toEqual([]);
}

async function boot(page: Page, { role = 'admin', w, theme, density = 'compact' }: { role?: 'admin' | 'member'; w: number; theme: 'light' | 'dark'; density?: 'large' | 'compact' | 'list' }) {
  await page.setViewportSize({ width: w, height: w > 800 ? 900 : 844 });
  await page.emulateMedia({ colorScheme: theme });
  const { services, categories } = makeCategorized(6, 4);
  categories[0].name = 'Media and everything we stream at home';
  categories[0].gridWidth = 6;
  categories.slice(1).forEach((c) => (c.gridWidth = 3));
  services[1].favorite = true;
  await mockApi(page, services, categories, role, density);
  await page.goto('/');
  await expect(page.getByTestId('app-grid-box').first()).toBeVisible();
  await chooseFromGearMenu(page, 'gear-edit-dashboard');
  await expect(page.getByTestId('arrange-toolbar')).toBeVisible();
  if (role === 'admin') await expect(page.getByTestId('box-menu')).toHaveCount(6);
}

for (const w of [390, 1440]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`checkpoints ${w} ${theme}`, async ({ page }) => {
      await boot(page, { w, theme });
      // Step 1 and 3 — arranging: toolbar and headers.
      await shot(page, `step-${w > 800 ? '01' : '03'}-arrange-${w}-${theme}`);
      // Step 2 — the box menu open, Half checked.
      await page.getByRole('button', { name: 'Manage Media and everything we stream at home' }).click();
      await expect(page.getByTestId('box-menu-content')).toBeVisible();
      // SPEC-box-layout-fill §6.1 — Half (span 6) is now 4 tiles across.
      await expect(page.getByRole('menuitemradio', { name: '4 tiles' })).toHaveAttribute('aria-checked', 'true');
      await shot(page, `step-02-menu-${w}-${theme}`);
      // Step 5 — the delete confirm, opened from the menu.
      await page.getByRole('menuitem', { name: 'Delete box…' }).click();
      await expect(page.getByTestId('box-delete-confirm')).toBeVisible();
      await shot(page, `step-05-delete-${w}-${theme}`);
      await page.keyboard.press('Escape');
      // Step 4 — scrolled down, the toolbar stuck under the top bar.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await shot(page, `step-04-sticky-${w}-${theme}`);
    });

    // Step 7 — a member arranging.
    test(`member ${w} ${theme}`, async ({ page }) => {
      await boot(page, { role: 'member', w, theme });
      await shot(page, `step-07-member-${w}-${theme}`);
    });
  }
}

// Step 6 — the tile icons at every density, 1440, light and dark.
for (const density of ['large', 'compact', 'list'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`icons ${density} ${theme}`, async ({ page }) => {
      await boot(page, { w: 1440, theme, density });
      await shot(page, `step-06-icons-${density}-${theme}`);
    });
  }
}

// Step 8 — the kid board on an iPad, picking favourites (the mocked kid's
// theme is Light, as §6.3 asks).
for (const theme of ['light'] as const) {
  test(`kid ipad ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await mockKidSession(page, ['plex', 'jellyfin', 'immich', 'kavita']);
    await page.goto('/');
    await expect(page.getByTestId('tool-link').first()).toBeVisible();
    await page.getByTestId('kid-favorites-toggle').click();
    await page.getByTestId('tile-favorite').first().click();
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    await shot(page, `step-08-kid-ipad-${theme}`);
  });
}
