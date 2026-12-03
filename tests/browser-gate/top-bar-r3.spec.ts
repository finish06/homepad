import { test, expect } from './fixtures';
import { mockApi, makeCategorized } from './mockApi';

// SPEC-design-system-v2-migration R3 — the top bar and its menus on registry
// parts, checked against Caleb's control rule (spec §3.1):
//   AC-D01 one shape per control: no badge or pill inside a button or menu item;
//   AC-D02 selected recolours the whole control;
//   AC-D03 no movement: a state change never resizes a control or moves another.

// The menu scales in (--duration-fast); measure once it has settled.
const settled = (page: import('@playwright/test').Page, id: string) =>
  page.getByTestId(id).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => undefined));

const box = (page: import('@playwright/test').Page, id: string) =>
  page.getByTestId(id).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
  });

test.beforeEach(async ({ page }) => {
  const { services, categories } = makeCategorized(2, 3);
  await mockApi(page, services, categories, 'admin');
  await page.route('**/api/me', (route) =>
    route.fulfill({ json: { id: 'u1', email: 'alex@example.com', role: 'admin', themePref: 'light', name: 'Alex Rivera', avatarColor: 'orange' } }),
  );
  await page.route('**/api/me', async (route) => {
    if (route.request().method() === 'PATCH') return route.fulfill({ json: {} });
    return route.fallback();
  });
  await page.goto('/');
  await expect(page.getByTestId('user-menu-trigger')).toBeVisible();
});

test('AC-D03: choosing a theme moves nothing in the segment', async ({ page }) => {
  await page.getByTestId('user-menu-trigger').click();
  await expect(page.getByTestId('user-menu')).toBeVisible();
  await settled(page, 'user-menu');
  const ids = ['theme-system', 'theme-light', 'theme-dark'];
  const before = await Promise.all(ids.map((id) => box(page, id)));
  await page.getByTestId('theme-dark').click();
  await expect(page.getByTestId('theme-dark')).toHaveAttribute('aria-checked', 'true');
  await settled(page, 'user-menu');
  const after = await Promise.all(ids.map((id) => box(page, id)));
  expect(after).toEqual(before);
  // AC-D02: the selected item's own box carries the fill, not a shape inside it.
  const fill = await page.getByTestId('theme-dark').evaluate((el) => getComputedStyle(el).backgroundColor);
  const rest = await page.getByTestId('theme-light').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fill).not.toBe(rest);
  expect(await page.getByTestId('theme-dark').locator('[data-slot=badge], [class*="rounded-full"]').count()).toBe(0);
});

test('AC-D03: the gear keeps its box when arranging turns on and off', async ({ page }) => {
  const off = await box(page, 'settings-gear');
  await page.getByTestId('settings-gear').click();
  await page.getByTestId('gear-edit-dashboard').click();
  await expect(page.getByTestId('settings-gear')).toHaveAttribute('data-active', 'true');
  expect(await box(page, 'settings-gear')).toEqual(off);
});

test('AC-D01: no badge or pill sits inside a top bar control or a menu item', async ({ page }) => {
  await page.getByTestId('user-menu-trigger').click();
  await expect(page.getByTestId('user-menu')).toBeVisible();
  const nested = await page.evaluate(
    () =>
      document.querySelectorAll(
        'header button [data-slot=badge], [role^=menuitem] [data-slot=badge], header a [data-slot=badge]',
      ).length,
  );
  expect(nested).toBe(0);
});

test('the account avatar is painted in the person\'s identity colour (hp-identity.css is loaded)', async ({ page }) => {
  const [fill, want] = await page.getByTestId('user-menu-trigger').locator('[data-identity]').first().evaluate((el) => {
    const rgb = (c: string) => {
      const x = document.createElement('canvas').getContext('2d')!;
      x.fillStyle = c;
      x.fillRect(0, 0, 1, 1);
      return Array.from(x.getImageData(0, 0, 1, 1).data).join(',');
    };
    const root = getComputedStyle(document.documentElement).getPropertyValue('--identity-orange').trim();
    return [rgb(getComputedStyle(el).backgroundColor), root ? rgb(root) : 'unset'];
  });
  expect(want).not.toBe('unset');
  expect(fill).toBe(want);
  expect(fill.endsWith(',255')).toBe(true);
});

test('reduced transparency: the floating bar is solid, with no blur and an opaque rim', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  await page.reload();
  await expect(page.getByTestId('user-menu-trigger')).toBeVisible();
  const bar = await page.getByTestId('app-header').locator('.glass').evaluate((el) => {
    const s = getComputedStyle(el);
    const probe = document.createElement('span');
    probe.style.color = 'var(--card)';
    document.body.append(probe);
    const card = getComputedStyle(probe).color;
    probe.remove();
    return { bg: s.backgroundColor, card, filter: s.backdropFilter };
  });
  expect(bar.filter).toBe('none');
  expect(bar.bg).toBe(bar.card);
});
