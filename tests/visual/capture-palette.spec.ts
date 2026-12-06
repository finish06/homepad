import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { mockPalette } from '../browser-gate/paletteMocks';
import { mockKidSession } from '../browser-gate/kidMocks';

// SPEC-command-palette-actions §6.3 — the screenshot checkpoints, for review
// against docs/mocks/m14/command-palette.html. Not a gate on its own (the
// browser gate's command-palette.spec.ts measures boxes and runs axe); this
// writes the PNGs:
//
//   npm run build && CAPTURE_DIR=/tmp/cap-palette npx playwright test -c playwright.visual.config.ts capture-palette

const OUT = resolve(process.env.CAPTURE_DIR ?? 'test-results/capture', 'command-palette');
mkdirSync(OUT, { recursive: true });

type Step = {
  name: string;
  w: number;
  h: number;
  touch: boolean;
  scheme: 'light' | 'dark';
  role: 'admin' | 'member' | 'kid';
  query: string;
};

const STEPS: Step[] = [
  { name: 'step-01-empty-1440-light', w: 1440, h: 900, touch: false, scheme: 'light', role: 'admin', query: '' },
  { name: 'step-02-mixed-820-dark', w: 820, h: 1180, touch: true, scheme: 'dark', role: 'admin', query: 'dark' },
  { name: 'step-03-status-down-390-light', w: 390, h: 844, touch: true, scheme: 'light', role: 'admin', query: 'status:down' },
  { name: 'step-04-actions-member-1440-dark', w: 1440, h: 900, touch: false, scheme: 'dark', role: 'member', query: '>' },
  { name: 'step-05-bad-group-390-dark', w: 390, h: 844, touch: true, scheme: 'dark', role: 'admin', query: 'group:xyz' },
  { name: 'step-06-kid-actions-820-light', w: 820, h: 1180, touch: true, scheme: 'light', role: 'kid', query: '>' },
];

async function open(page: Page, query: string) {
  await page.getByTestId('launcher-trigger').click();
  const input = page.getByTestId('launcher-input');
  await input.fill('>');
  await expect(page.getByTestId('launcher-hint')).toHaveText('Actions only. Delete > to search apps.');
  await input.fill(query);
  // The open fade (0.14s) finished, so the picture isn't half transparent.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
}

for (const s of STEPS) {
  test.describe(s.name, () => {
    test.use({ viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch, colorScheme: s.scheme });
    test(s.name, async ({ page }) => {
      if (s.role === 'kid') await mockKidSession(page, ['plex', 'jellyfin', 'immich']);
      else await mockPalette(page, s.role, { theme: s.scheme });
      await page.goto('/');
      await expect(page.getByTestId('tool-link').first()).toBeVisible();
      await open(page, s.query);
      await page.screenshot({ path: `${OUT}/${s.name}.png` });
    });
  });
}
