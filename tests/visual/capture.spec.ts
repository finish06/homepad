import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { FIXED_NOW, mockHousehold, type Who } from './fixture';

// SPEC-design-system-v2-migration AC-G3 — the before / after capture each round
// is reviewed with. Not a gate on its own: it writes PNGs, and
// scripts/visual-diff.mjs compares two capture folders (a round's base and its
// head). Run it against a build of each commit:
//
//   npm run build && CAPTURE_DIR=/tmp/cap-head npx playwright test -c playwright.visual.config.ts
//
// Screens: the dashboard, the account menu, Add app, My settings, Accounts,
// the kid editor, the status panel, the kid board and sign-in, at 390 / 768 (touch) and 1440,
// light and dark.

const OUT = resolve(process.env.CAPTURE_DIR ?? 'test-results/capture');
mkdirSync(OUT, { recursive: true });

const WIDTHS = [
  { w: 390, h: 844, touch: true },
  { w: 768, h: 1024, touch: true },
  { w: 1440, h: 900, touch: false },
] as const;
const MODES = ['light', 'dark'] as const;

type Screen = { name: string; who: Who; open?: (page: Page) => Promise<void>; fullPage: boolean };

const SCREENS: Screen[] = [
  { name: 'dashboard', who: 'admin', fullPage: true },
  {
    name: 'account-menu',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('user-menu-trigger').click();
      await expect(page.getByTestId('user-menu')).toBeVisible();
    },
  },
  {
    name: 'add-app',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('settings-gear').click();
      await page.getByTestId('gear-add-custom-app').click();
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
  {
    // SPEC-design-system-v2-migration R6 — the tile editor (Media's Plex: slow,
    // monitored), opened from Edit tiles.
    name: 'tile-edit',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('settings-gear').click();
      await page.getByTestId('gear-edit-dashboard').click();
      await page.getByRole('button', { name: 'Edit tile: Plex' }).click();
      await expect(page.getByTestId('tile-edit-modal')).toBeVisible();
      await expect(page.getByTestId('tile-field-title')).toBeFocused();
    },
  },
  {
    name: 'settings',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('user-menu-trigger').click();
      await page.getByTestId('menu-my-settings').click();
      await expect(page.getByTestId('settings-panel')).toBeVisible();
    },
  },
  {
    // R7 — Admin Panel → Widgets, the section Kare's settings-widgets mock
    // draws (the switches, the Time radio group, the Units segment).
    name: 'admin-widgets',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('user-menu-trigger').click();
      await page.getByTestId('menu-admin-settings').click();
      const widgets = page.getByTestId('settings-widgets');
      await expect(widgets).toBeVisible();
      await widgets.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    },
  },
  {
    // R8 — Admin Panel → Accounts: the rows, the Manage menus, the invites.
    name: 'accounts',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('user-menu-trigger').click();
      await page.getByTestId('menu-accounts').click();
      await expect(page.getByTestId('account-row')).toHaveCount(4);
    },
  },
  {
    // R8 — Maya's editor: colour, the app checklist, her device.
    name: 'kid-editor',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('user-menu-trigger').click();
      await page.getByTestId('menu-accounts').click();
      await page.getByRole('button', { name: /^Edit Maya/ }).click();
      await expect(page.getByTestId('kid-checklist')).toBeVisible();
    },
  },
  {
    // SPEC-design-system-v2-migration R10 — the ⌘K launcher, second row selected.
    name: 'launcher',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('launcher-trigger').click();
      await expect(page.getByTestId('launcher-input')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByTestId('launcher-result').nth(1)).toHaveAttribute('aria-selected', 'true');
    },
  },
  {
    // R10 — the alert history (empty) and the changelog, both registry dialogs.
    name: 'alert-history',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('alert-bell').click();
      await expect(page.getByRole('dialog', { name: 'Alert History' })).toBeVisible();
    },
  },
  {
    name: 'changelog',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('changelog-open').click();
      await expect(page.getByRole('dialog', { name: 'Changelog' })).toBeVisible();
    },
  },
  {
    // R10 — arranging; SPEC-edit-mode-controls: the toolbar replaced the banner.
    name: 'edit-mode',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      await page.getByTestId('settings-gear').click();
      await page.getByTestId('gear-edit-dashboard').click();
      await expect(page.getByTestId('arrange-toolbar')).toBeVisible();
    },
  },
  {
    // SPEC-tile-status-history TASK-017b — the status panel on a Down app:
    // a popover from 640px, the bottom sheet on a phone.
    name: 'status-panel',
    who: 'admin',
    fullPage: false,
    open: async (page) => {
      const status = page.locator('.app-grid-tool-wrap:not([data-favorite-copy]) button[aria-label^="Status for Emby:"]');
      await status.scrollIntoViewIfNeeded();
      await status.click();
      await expect(page.getByRole('dialog', { name: 'Emby status' })).toBeVisible();
    },
  },
  { name: 'kid-board', who: 'kid', fullPage: true },
  { name: 'sign-in', who: 'signed-out', fullPage: false },
];

for (const { w, h, touch } of WIDTHS) {
  test.describe(`${w}px`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
    for (const mode of MODES) {
      for (const s of SCREENS) {
        test(`${s.name} ${mode}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
          await page.clock.setFixedTime(FIXED_NOW);
          // The boot theme script reads this cache before /api/me answers.
          await page.addInitScript((m) => localStorage.setItem('homepad.theme', m), mode);
          await mockHousehold(page, s.who, mode);
          await page.goto('/');
          if (s.who === 'signed-out') await expect(page.getByRole('button', { name: /sign in/i }).first()).toBeVisible();
          else await expect(page.locator('[data-box-id]').first()).toBeVisible();
          // Every lazy chunk (the clock and weather strip, icons) has landed.
          await page.waitForLoadState('networkidle');
          if (s.who === 'admin') await expect(page.getByText('Rotterdam').first()).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          // Analysis only: extra CSS to switch one cause off while diffing.
          if (process.env.CAPTURE_CSS) await page.addStyleTag({ content: process.env.CAPTURE_CSS });
          if (s.open) await s.open(page);
          // Let menus and dialogs finish opening (reduced motion makes this short).
          await page.waitForTimeout(300);
          // AC-G4 / AC-G5 — with CAPTURE_GATES=1, axe (WCAG 2.2 AA, colour
          // contrast included) and the 44px touch floor run on the same frame,
          // and the findings land next to the PNG as <frame>.gates.json.
          if (process.env.CAPTURE_GATES) {
            await page.addScriptTag({ path: resolve('node_modules/axe-core/axe.min.js') });
            const axe = await page.evaluate(async () => {
              const w = window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } };
              const r = await w.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
              return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')) }));
            });
            // The design system's tappable set (tokens/touch-targets.json), minus
            // marked inline links; unrendered and aria-hidden nodes are skipped.
            const small = touch
              ? await page.evaluate(() => {
                  const sel = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"]';
                  return Array.from(document.querySelectorAll<HTMLElement>(sel))
                    .filter((e) => !e.matches('a[data-inline]') && !e.closest('[aria-hidden="true"]') && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')
                    .map((e) => ({ e, r: e.getBoundingClientRect() }))
                    .filter(({ r }) => r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44))
                    .map(({ e, r }) => `${e.tagName.toLowerCase()}${e.dataset.testid ? `[data-testid=${e.dataset.testid}]` : ''}.${(e.className || '').toString().split(' ')[0]} ${Math.round(r.width)}×${Math.round(r.height)}`);
                })
              : [];
            writeFileSync(`${OUT}/${s.name}-${w}-${mode}.gates.json`, JSON.stringify({ axe, touchUnder44: small }, null, 2));
          }
          await page.screenshot({
            path: `${OUT}/${s.name}-${w}-${mode}.png`,
            fullPage: s.fullPage,
            animations: 'disabled',
            caret: 'hide',
            // The build id differs between the two commits of a pair by design.
            mask: [page.getByTestId('changelog-open')],
          });
        });
      }
    }
  });
}
