import { resolve } from 'node:path';
import { test, expect } from './fixtures';
import type { Locator, Page } from '@playwright/test';
import { mockPalette } from './paletteMocks';
import { mockKidSession } from './kidMocks';

// SPEC-command-palette-actions (#721) — Ctrl-K's actions, groups and filters
// in a real browser: the keys and what they run, the roles, and Caleb's
// control rule measured with bounding boxes (AC-031: nothing moves; AC-032:
// 44px rows; AC-030: the selected row recolours as a whole), axe colour
// contrast (AC-034) and reduced motion (AC-035), at 390, 820 and 1440, light
// and dark.

const WIDTHS = [
  { w: 390, h: 844, touch: true },
  { w: 820, h: 1180, touch: true },
  { w: 1440, h: 900, touch: false },
] as const;
const SCHEMES = ['light', 'dark'] as const;

type Box = { x: number; y: number; width: number; height: number };

const input = (page: Page) => page.getByTestId('launcher-input');
const modal = (page: Page) => page.getByTestId('launcher-modal');
const options = (page: Page) => page.getByTestId('launcher-results').getByRole('option');

// Open from the header and wait for the palette's lazy chunk (AC-036): '>'
// says "Actions only" only once it is here.
async function openPalette(page: Page) {
  await page.getByTestId('launcher-trigger').click();
  await expect(input(page)).toBeFocused();
  await input(page).fill('>');
  await expect(page.getByTestId('launcher-hint')).toHaveText('Actions only. Delete > to search apps.');
  await input(page).fill('');
  await settled(modal(page));
}

async function boot(page: Page, role: 'admin' | 'member' = 'admin', opts: Parameters<typeof mockPalette>[2] = {}) {
  const mock = await mockPalette(page, role, opts);
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  return mock;
}

async function settled(root: Locator) {
  await root.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
}

const box = async (l: Locator): Promise<Box> => {
  const b = await l.boundingBox();
  if (!b) throw new Error('no box');
  return b;
};

// The parts of `after` that moved against `before` (more than half a pixel).
function moved(after: Box, before: Box, what: string): string[] {
  return (['x', 'y', 'width', 'height'] as const)
    .filter((k) => Math.abs(after[k] - before[k]) > 0.5)
    .map((k) => `${what}: ${k} ${before[k]} → ${after[k]}`);
}

function expectSame(after: Box, before: Box, what: string) {
  expect(moved(after, before, what)).toEqual([]);
}

// Every option and its parts, placed in the results' scrolled content (so a
// scroll to keep the selection in view isn't a move). The ⏎ key is left out:
// it is the one part that moves rows, into a slot each row keeps for it.
async function rowBoxes(page: Page): Promise<Box[][]> {
  return page.getByTestId('launcher-results').evaluate((list) => {
    const top = list.getBoundingClientRect().top - list.scrollTop;
    return Array.from(list.querySelectorAll('[role="option"]')).map((row) =>
      [row, ...Array.from(row.querySelectorAll('*'))]
        .filter((n) => !n.closest('[data-slot="kbd-group"]'))
        .map((n) => {
          // A part not drawn at this width (display: none) has no box to move.
          if (n.getClientRects().length === 0) return { x: 0, y: 0, width: 0, height: 0 };
          const r = n.getBoundingClientRect();
          return { x: r.x, y: r.y - top, width: r.width, height: r.height };
        }),
    );
  });
}

async function axeContrast(page: Page) {
  await page.addScriptTag({ path: resolve(process.cwd(), 'node_modules/axe-core/axe.min.js') });
  return page.evaluate(async () => {
    const axe = (window as unknown as {
      axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; impact: string; nodes: { html: string }[] }[] }> };
    }).axe;
    const r = await axe.run(document.querySelector('[data-testid="launcher-modal"]'), {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    });
    return r.violations
      .filter((v) => v.id === 'color-contrast' || v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`);
  });
}

test.describe('keys and actions', () => {
  test.use({ hasTouch: false });

  // TC-001
  test('> actions: theme dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    const mock = await boot(page, 'member');
    await openPalette(page);
    const trigger = page.getByTestId('launcher-trigger');
    await input(page).fill('>dark');
    await expect(options(page)).toHaveCount(1);
    await expect(options(page).first()).toHaveAccessibleName('Theme: Dark');
    await expect(options(page).first()).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('launcher-live')).toHaveText('1 result');
    await page.keyboard.press('Enter');
    await expect(modal(page)).toHaveCount(0);
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await expect(trigger).toBeFocused();
    expect(mock.mePatches).toEqual([{ themePref: 'dark' }]);
  });

  // TC-002, at the keyboard: Ctrl-K, type, ↓ across sections, wrap.
  test('sections in order: apps, groups, actions; one keyboard list', async ({ page }) => {
    await boot(page);
    await openPalette(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    await expect(input(page)).toBeFocused();
    await input(page).fill('dark');
    const groups = page.getByTestId('launcher-results').getByRole('group');
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0)).toHaveAttribute('aria-label', 'Apps');
    await expect(groups.nth(1)).toHaveAttribute('aria-label', 'Actions');
    await expect(page.getByTestId('launcher-live')).toHaveText('2 results: 1 app, 1 action');
    await expect(options(page).nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(options(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(options(page).nth(0)).toHaveAttribute('aria-selected', 'true');
  });

  // TC-003
  test('role-aware actions', async ({ page }) => {
    const ADMIN_ONLY = ['Add apps', 'Add custom app', 'Admin settings', 'Accounts'];
    const QUERIES = ['>', 'admin', 'accounts', 'add', '>admin'];
    for (const role of ['admin', 'member'] as const) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await boot(page, role);
      await openPalette(page);
      await input(page).fill('>');
      const words = await page.getByTestId('launcher-results').innerText();
      for (const label of ADMIN_ONLY) {
        if (role === 'admin') expect(words, `admin sees ${label}`).toContain(label);
      }
      for (const q of QUERIES) {
        await input(page).fill(q);
        const text = (await modal(page).innerText()) + (await modal(page).innerHTML());
        if (role === 'member') for (const label of ADMIN_ONLY) expect(text, `member "${q}"`).not.toContain(label);
      }
      await page.keyboard.press('Escape');
    }

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const kid = await mockKidSession(page, ['plex', 'jellyfin', 'immich']);
    await page.goto('/');
    await expect(page.getByTestId('tool-link')).toHaveCount(3);
    await openPalette(page);
    await input(page).fill('>');
    await expect(options(page)).toHaveCount(4);
    expect(await options(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual([
      'Theme: System',
      'Theme: Light, Current',
      'Theme: Dark',
      'Log out',
    ]);
    for (const q of QUERIES) {
      await input(page).fill(q);
      const html = await modal(page).innerHTML();
      for (const label of [...ADMIN_ONLY, 'Refresh status', 'Alert history', 'My settings']) {
        expect(html, `kid "${q}"`).not.toContain(label);
      }
    }
    // A kid's action runs, and nothing the kid may not call is called.
    await input(page).fill('>dark');
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    expect(kid.mePatches).toEqual([{ themePref: 'dark' }]);
    expect(kid.forbidden).toEqual([]);
  });

  // TC-005
  test('group completion', async ({ page }) => {
    await boot(page);
    await openPalette(page);
    await input(page).fill('group:');
    const values = page.getByTestId('launcher-value-row');
    await expect(values).toHaveCount(5);
    await expect(values.getByTestId('launcher-row-label')).toHaveText([
      'group:Favorites',
      'group:Media',
      'group:"Home media"',
      'group:Network',
      'group:Tools',
    ]);
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(input(page)).toHaveValue('group:network ');
    await expect(input(page)).toBeFocused();
    await expect(options(page)).toHaveCount(3);
    await expect(page.getByTestId('launcher-hint')).toHaveText('Showing: apps in Network');
    await input(page).fill('group:"home media"');
    await expect(options(page)).toHaveCount(11);
    await expect(page.getByRole('group', { name: 'Home media' })).toBeVisible();
  });

  // TC-007
  test('jump to a group', async ({ page }) => {
    // SPEC-box-layout-fill — the packed grid is shorter, so the folded box
    // starts below the fold only on a shorter window.
    await page.setViewportSize({ width: 1440, height: 560 });
    const mock = await boot(page, 'member', { collapsed: ['cat-net'] });
    const net = page.locator('[data-box-id="cat-net"]');
    const heading = net.getByTestId('box-title');
    await expect(net).toHaveClass(/is-collapsed/);
    await expect(heading).not.toBeInViewport();
    await openPalette(page);
    mock.startRecording();
    await input(page).fill('netw');
    const row = page.getByTestId('launcher-group-row');
    await expect(row).toHaveAccessibleName(/^Network, 3 apps, 1 down$/);
    while ((await row.getAttribute('aria-selected')) !== 'true') await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(modal(page)).toHaveCount(0);
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    await expect(net).toHaveClass(/is-collapsed/);
    expect(mock.requests).toEqual([]);
  });

  // TC-006
  test('honest no-results', async ({ page }) => {
    await boot(page);
    await openPalette(page);
    const cases: [string, string][] = [
      ['status:sleepy', 'homepad doesn’t know the status “sleepy”.'],
      ['group:xyz', 'There’s no group called “xyz”.'],
      ['is:pinned', 'homepad doesn’t know “is:pinned”.'],
      ['zzzz', 'No apps, groups or actions match “zzzz”.'],
    ];
    for (const [q, title] of cases) {
      await input(page).fill(q);
      await expect(page.getByTestId('launcher-no-results')).toContainText(title);
      await expect(page.getByTestId('launcher-live')).toHaveText(title);
      await expect(options(page)).toHaveCount(0);
    }
  });

  // TC-008
  test('nothing recorded', async ({ page, context }) => {
    await context.route('https://*.example.test/**', (r) => r.fulfill({ status: 200, body: 'ok' }));
    context.on('page', (p) => {
      if (p !== page) void p.close();
    });
    await boot(page);
    const keys = () => page.evaluate(() => Object.keys(localStorage).sort());
    // The grid keeps its skeleton's shape (SPEC-dashboard-empty-loading §3.1);
    // that is the page's own write, before the palette is touched.
    await expect.poll(keys).toContain('homepad.gridShape');
    const before = await keys();
    await openPalette(page);
    const emptyBox = await options(page).evaluateAll((els) => els.map((e) => e.id));

    // an app
    await input(page).fill('sonarr');
    await page.keyboard.press('Enter');
    await expect(modal(page)).toHaveCount(0);
    // a group
    await openPalette(page);
    await input(page).fill('netw');
    await page.getByTestId('launcher-group-row').click();
    await expect(modal(page)).toHaveCount(0);
    // an action
    await openPalette(page);
    await input(page).fill('>my settings');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('settings-panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('settings-panel')).toHaveCount(0);

    expect(await keys()).toEqual(before);
    await openPalette(page);
    expect(await options(page).evaluateAll((els) => els.map((e) => e.id))).toEqual(emptyBox);
    await expect(page.getByRole('group', { name: /recent/i })).toHaveCount(0);
  });
});

for (const vp of WIDTHS) {
  test.describe(`at ${vp.w}`, () => {
    test.use({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch });

    // TC-004
    test('status filter', async ({ page }) => {
      await boot(page);
      await openPalette(page);
      await input(page).fill('status:down');
      await expect(page.getByTestId('launcher-result')).toHaveCount(2);
      await expect(page.getByTestId('launcher-hint')).toHaveText('Showing: Down');
      await expect(page.getByTestId('launcher-live')).toHaveText('2 apps are Down');
      await input(page).fill('status:down status:slow');
      await expect(page.getByTestId('launcher-result')).toHaveCount(3);
      await expect(page.getByTestId('launcher-hint')).toHaveText('Showing: Down, Slow');
      await input(page).fill('status:down status:slow son');
      await expect(page.getByTestId('launcher-result')).toHaveCount(1);
      await expect(page.getByTestId('launcher-live')).toHaveText('1 app is Down or Slow');
      await expect(page.locator('[data-testid="launcher-group-row"], [data-testid="launcher-action-row"], [data-testid="launcher-web-row"]')).toHaveCount(0);
    });

    // AC-032
    test('row heights and touch', async ({ page }) => {
      await boot(page);
      await openPalette(page);
      for (const q of ['', 'me', '>', 'group:', 'status:']) {
        await input(page).fill(q);
        await expect(options(page).first()).toBeVisible();
        const heights = await options(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
        for (const h of heights) expect(h, `"${q}" row height`).toBeGreaterThanOrEqual(44);
      }
      const hint = page.getByTestId('launcher-hint');
      await expect(hint).toBeVisible();
      expect((await box(hint)).height).toBe(32);
      if (vp.touch) await expect(page.getByTestId('launcher-footer')).toBeHidden();
      else await expect(page.getByTestId('launcher-footer')).toContainText('actions');
      // The clear button and the search field: 44px on a coarse pointer.
      if (vp.touch) expect((await box(input(page))).height).toBeGreaterThanOrEqual(44);
    });

    for (const scheme of SCHEMES) {
      // TC-009, AC-031
      test(`same boxes in every mode (${scheme})`, async ({ page }) => {
        // Every row of four lists, one selection move at a time.
        test.setTimeout(90_000);
        await page.emulateMedia({ colorScheme: scheme });
        await boot(page);
        await openPalette(page);
        const panel = await box(modal(page));
        const hint = await box(page.getByTestId('launcher-hint'));
        const field = await box(input(page));
        for (const q of ['s', 'status:down', '>', 'group:', 'zzzz', 'dark', 'status:sleepy', '']) {
          await input(page).fill(q);
          await expect(page.getByTestId('launcher-live')).not.toHaveText('');
          expectSame(await box(modal(page)), panel, `panel "${q}"`);
          expectSame(await box(page.getByTestId('launcher-hint')), hint, `hint "${q}"`);
          expectSame(await box(input(page)), field, `field "${q}"`);
        }
        // Each row's box (and its parts) is the same selected or not.
        for (const q of ['', '>', 'me', 'group:']) {
          await input(page).fill(q);
          await expect(options(page).first()).toHaveAttribute('aria-selected', 'true');
          const n = await options(page).count();
          await page.keyboard.press('ArrowDown');
          await expect(options(page).nth(1)).toHaveAttribute('aria-selected', 'true');
          const base = await rowBoxes(page);
          // Compared in plain code and asserted once per list: an expect per
          // part per move is tens of thousands of steps.
          const moves: string[] = [];
          for (let i = 0; i < n; i++) {
            await page.keyboard.press(i === 0 ? 'Home' : 'ArrowDown');
            await expect(options(page).nth(i)).toHaveAttribute('aria-selected', 'true');
            const now = await rowBoxes(page);
            if (now.length !== base.length) moves.push(`"${q}": ${base.length} rows → ${now.length}`);
            now.forEach((parts, r) =>
              parts.forEach((b, p) => moves.push(...moved(b, base[r][p], `"${q}" row ${r} part ${p} with row ${i} selected`))),
            );
          }
          moves.push(...moved(await box(modal(page)), panel, `panel "${q}" after the walk`));
          expect(moves).toEqual([]);
        }
      });

      // AC-030, AC-034
      test(`colour contrast and one-shape rows (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await boot(page);
        await openPalette(page);
        for (const q of ['', 'dark', '>', 'status:down', 'group:', 'zzzz']) {
          await input(page).fill(q);
          await settled(modal(page));
          expect(await axeContrast(page), `axe "${q}"`).toEqual([]);
        }
        // A Down app selected: its words take the row's foreground, as every part does.
        await input(page).fill('status:down');
        const row = page.getByTestId('launcher-result').first();
        await expect(row).toHaveAttribute('aria-selected', 'true');
        const colours = await row.evaluate((el) => {
          const fg = getComputedStyle(el).color;
          return {
            fg,
            status: getComputedStyle(el.querySelector('[data-testid="launcher-result-status"]')!).color,
            badges: el.querySelectorAll('[data-slot="badge"]').length,
          };
        });
        expect(colours.status).toBe(colours.fg);
        expect(colours.badges).toBe(0);
        expect(await axeContrast(page)).toEqual([]);
      });
    }
  });
}

// AC-035
test('reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await boot(page);
  await page.getByTestId('launcher-trigger').click();
  await expect(input(page)).toBeFocused();
  const running = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .map((a) => `${(a as CSSAnimation).animationName ?? 'transition'} ${a.effect?.getComputedTiming().duration}`)
        .filter((a) => !/ 0(\.0\d*)?$/.test(a)),
    );
  expect(await running()).toEqual([]);
  for (const q of ['>', 'status:down', 'group:', 'zzzz']) {
    await input(page).fill(q);
    await page.keyboard.press('ArrowDown');
    expect(await running(), q).toEqual([]);
  }
});
