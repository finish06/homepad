import { test, expect } from './fixtures';
import { INFO_OFF, INFO_ON, mockWidgets } from '../browser-gate/widgetMocks';

// SPEC-status-widgets — the user test cases that run against the built app
// with the API mocked (tests/browser-gate/widgetMocks.ts). Both projects in
// playwright.config.ts: desktop 1440 and iPhone 13.

test('TC-001 — an admin attaches Jellyfin, tests it and saves', async ({ page }) => {
  const mock = await mockWidgets(page, { role: 'admin', density: 'compact' });
  await page.goto('/');
  await page.getByTestId('settings-gear').click();
  await page.getByTestId('gear-edit-dashboard').click();
  await page.getByRole('button', { name: 'Edit tile: Jellyfin' }).click();

  const section = page.getByTestId('widget-section');
  await expect(section.getByText('Suggested')).toBeVisible();
  await section.getByLabel('Address').fill('http://jellyfin.home.arpa:8096');
  await section.getByLabel('API key').fill('k-test');
  await section.getByRole('button', { name: 'Test connection' }).click();
  const result = section.getByTestId('widget-test-result');
  await expect(result).toContainText('✓ Connected to Jellyfin 10.10.3.');
  await expect(result).toContainText('0 playing · 1,204 movies');
  expect(mock.tests[0]).toMatchObject({ kind: 'jellyfin', secret: 'k-test' });

  await page.getByTestId('tile-edit-save').click();
  await expect(page.getByTestId('tile-edit-modal')).toBeHidden();
  expect(mock.puts[0]).toMatchObject({
    kind: 'jellyfin',
    address: 'http://jellyfin.home.arpa:8096',
    fields: ['playing', 'movies', 'series'],
    intervalS: 60,
  });
});

test('TC-008 — the admin turns on the clock and the weather; their cards appear', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (/open-meteo\.com/.test(r.url())) external.push(r.url());
  });
  const mock = await mockWidgets(page, { role: 'admin', density: 'compact', info: INFO_OFF });
  await page.goto('/');
  await expect(page.getByTestId('tool-link').first()).toBeVisible();
  await expect(page.getByTestId('widget-clock')).toHaveCount(0);
  await expect(page.getByTestId('widget-weather')).toHaveCount(0);

  await page.getByTestId('user-menu-trigger').click();
  await page.getByTestId('menu-admin-settings').click();
  const widgets = page.getByTestId('settings-widgets');
  await widgets.getByRole('switch', { name: 'Clock' }).click();
  await widgets.getByLabel('Place').fill('Rotterdam');
  await widgets.getByRole('button', { name: 'Find' }).click();
  await widgets.getByRole('button', { name: 'Rotterdam, South Holland, Netherlands' }).click();
  await expect(widgets.getByText('Rotterdam, Netherlands ✓')).toBeVisible();
  await widgets.getByRole('switch', { name: 'Weather' }).click();
  await expect(widgets.getByRole('switch', { name: 'Weather' })).toHaveAttribute('aria-checked', 'true');
  expect(mock.settings).toEqual([
    { clockEnabled: true },
    { weatherPlace: 'Rotterdam', weatherLat: 51.92, weatherLon: 4.48 },
    { weatherEnabled: true },
  ]);
  await page.getByTestId('settings-close').click();

  await expect(page.getByTestId('widget-clock').getByTestId('glance-time')).toBeVisible();
  await expect(page.getByTestId('widget-weather').getByRole('link', { name: 'Open-Meteo' })).toBeVisible();
  expect(external, 'the browser called Open-Meteo').toEqual([]);
});

test('TC-009 — ⌘K searches the web after the app matches', async ({ page, context }) => {
  await mockWidgets(page, { role: 'member', density: 'compact', info: INFO_ON });
  await page.goto('/');
  await expect(page.getByTestId('launcher-trigger')).toBeVisible();
  await page.getByTestId('launcher-trigger').click();
  const input = page.getByTestId('launcher-input');
  await input.fill('jelly');
  const rows = page.getByRole('option');
  await expect(rows.first()).toContainText('Jellyfin');
  await expect(rows.last()).toHaveText(/Search the web for “jelly”/);

  // TC-009's multi-word query. The app ranker doesn't match "jelly fin
  // subtitles" to Jellyfin (it never did), so here the web row is the only
  // row, selected, and the words are encoded.
  await input.fill('jelly fin subtitles');
  const web = page.getByTestId('launcher-web-row');
  await expect(rows).toHaveCount(1);
  await expect(web).toHaveAttribute('aria-selected', 'true');
  await expect(web).toHaveAttribute('href', 'https://duckduckgo.com/?q=jelly%20fin%20subtitles');
  // Don't leave the sandbox: answer the new tab locally.
  await context.route('https://duckduckgo.com/**', (r) => r.fulfill({ status: 200, body: 'ok' }));
  const [tab] = await Promise.all([context.waitForEvent('page'), web.click()]);
  expect(tab.url()).toContain('q=jelly%20fin%20subtitles');
});

// SPEC-health-widget §4.6 — "Show widgets" became one switch per widget and
// "Numbers on tiles" (OQ-2), each saving the whole list.
test('TC-011 — a member hides the tile numbers and the clock, for this user only', async ({ page }) => {
  const mock = await mockWidgets(page, { role: 'member', density: 'compact', info: INFO_ON });
  await page.goto('/');
  const line = page.locator('.app-grid-tool-wrap', { hasText: 'Sonarr' }).getByTestId('tile-statusline');
  await expect(line).toHaveText('3 this week · 1 in queue');
  await expect(page.getByTestId('widget-clock')).toBeVisible();

  await page.getByTestId('user-menu-trigger').click();
  await page.getByTestId('menu-my-settings').click();
  await page.getByRole('switch', { name: 'Numbers on tiles' }).click();
  await page.getByRole('switch', { name: 'Clock' }).click();
  await page.getByTestId('settings-close').click();

  await expect(line).toHaveText('✓\uFE0E Online · 41 ms');
  await expect(page.getByTestId('widget-clock')).toHaveCount(0);
  await expect(page.getByTestId('widget-weather')).toBeVisible();
  // #805 — each switch changes the page first and saves after
  // (hiddenWidgetsPref.ts), so the second PATCH can still be on its way when
  // the page has changed. Wait for it rather than reading the list once.
  const patches = () => mock.responses.filter((r) => r.method === 'PATCH' && r.path === '/api/me');
  await expect.poll(() => patches().length, { message: 'each choice is saved on the account' }).toBe(2);
  expect(JSON.parse(patches()[1].body).hiddenWidgets).toEqual(['clock', 'tiles']);
});

// SPEC-health-widget §9 — the household switch and a person's own choice are
// separate: an admin turns Health off and on, and a member who hid the clock
// still has no clock afterwards.
test('TC-012 — the admin turns Health off for everyone and back on; a member keeps their own choices', async ({
  page,
  context,
}) => {
  const admin = await mockWidgets(page, { role: 'admin', density: 'compact', info: INFO_ON });
  const memberPage = await context.newPage();
  await mockWidgets(memberPage, {
    role: 'member',
    density: 'compact',
    info: INFO_ON,
    hiddenWidgets: ['clock'],
    household: admin,
  });

  await memberPage.goto('/');
  await expect(memberPage.getByTestId('widget-health')).toBeVisible();
  await expect(memberPage.getByTestId('widget-weather')).toBeVisible();
  await expect(memberPage.getByTestId('widget-clock')).toHaveCount(0);

  await page.goto('/');
  await page.getByTestId('user-menu-trigger').click();
  await page.getByTestId('menu-admin-settings').click();
  const widgets = page.getByTestId('settings-widgets');
  const health = widgets.getByRole('switch', { name: 'Health' });
  await expect(health).toHaveAttribute('aria-checked', 'true');
  await health.click();
  await expect(health).toHaveAttribute('aria-checked', 'false');
  expect(admin.settings).toContainEqual({ healthEnabled: false });

  await memberPage.reload();
  await expect(memberPage.getByTestId('widget-weather')).toBeVisible();
  await expect(memberPage.getByTestId('widget-health')).toHaveCount(0);
  // Status still reaches them: the bell is there (AC-022).
  await expect(memberPage.getByTestId('alert-bell')).toBeVisible();

  await health.click();
  await expect(health).toHaveAttribute('aria-checked', 'true');
  await memberPage.reload();
  await expect(memberPage.getByTestId('widget-health')).toBeVisible();
  await expect(memberPage.getByTestId('widget-clock')).toHaveCount(0);
});
