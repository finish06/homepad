import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import CommandLauncher from './CommandLauncher';
import { LauncherProvider } from './launcher';
import type { Category, Service, ServiceStatus } from '../api';

import { REFRESH_WORDS, type AppActions, type Role } from './actions';
import { loadPalette } from './paletteLoader';

// SPEC-command-palette-actions — Ctrl-K's actions, groups and filters, in
// jsdom: sections, keys, the live message, the hint line, the honest
// no-results copy, the jump to a group and "nothing is recorded". Layout (the
// fixed panel, rows that never move, 44px) is measured in the browser gate
// (tests/browser-gate/command-palette.spec.ts).

function svc(over: Partial<Service> & { id: string; name: string }): Service {
  return {
    slug: over.id,
    description: '',
    url: `https://${over.id}.example.test`,
    icon: 'x',
    status: 'UP',
    favorite: false,
    iconLight: false,
    iconDark: false,
    categoryId: null,
    categoryName: null,
    ...over,
  };
}

const CATS: Category[] = [
  { id: 'cat-media', name: 'Media', sortIndex: 0, gridWidth: 3 },
  { id: 'cat-home', name: 'Home media', sortIndex: 1, gridWidth: 3 },
  { id: 'cat-net', name: 'Network', sortIndex: 2, gridWidth: 3 },
  { id: 'cat-tools', name: 'Tools', sortIndex: 3, gridWidth: 3 },
];
const inCat = (id: string) => ({ categoryId: id, categoryName: CATS.find((c) => c.id === id)!.name });

const CATALOG: Service[] = [
  svc({ id: 'plex', name: 'Plex', ...inCat('cat-media'), favorite: true }),
  svc({ id: 'sonarr', name: 'Sonarr', ...inCat('cat-media'), status: 'DOWN' }),
  svc({ id: 'immich', name: 'Immich', ...inCat('cat-home'), status: 'DEGRADED' }),
  svc({ id: 'pihole', name: 'Pi-hole', ...inCat('cat-net') }),
  svc({ id: 'router', name: 'Router', ...inCat('cat-net'), status: 'NOT_MONITORED' }),
  svc({ id: 'darktable', name: 'Darktable', ...inCat('cat-tools'), status: 'UNKNOWN' }),
];

function appActions(over: Partial<AppActions> = {}): AppActions {
  return {
    role: 'admin',
    themePref: 'light',
    editMode: false,
    attentionAvailable: false,
    setTheme: vi.fn(async () => true),
    logout: vi.fn(),
    toggleArrange: vi.fn(),
    goToDashboard: vi.fn(),
    openMySettings: vi.fn(),
    refresh: vi.fn(async () => 'refreshed' as const),
    openAlerts: vi.fn(),
    openChangelog: vi.fn(),
    showAttention: vi.fn(),
    openLibrary: vi.fn(),
    openCustomApp: vi.fn(),
    openAdminSettings: vi.fn(),
    openAccounts: vi.fn(),
    ...over,
  };
}

type Opts = {
  role?: Role;
  services?: Service[];
  webSearch?: { name: string; url: string } | null;
  loading?: boolean;
  actions?: AppActions;
  // The boxes the page draws, as AppGrid marks them (default: Favorites and
  // the four categories, in order).
  boxes?: { id: string; name: string }[] | null;
};

const PAGE = [{ id: '__favorites__', name: 'Favorites' }, ...CATS.map((c) => ({ id: c.id, name: c.name }))];

function setup({ role = 'admin', services = CATALOG, webSearch = null, loading = false, actions, boxes = PAGE }: Opts = {}) {
  const ctx = actions ?? appActions({ role });
  const utils = render(
    <LauncherProvider>
      <button data-testid="outside-button">prior focus</button>
      {(boxes ?? []).map((b) =>
        b.id === '__favorites__' ? (
          <section key={b.id} data-testid="favorites-box">
            <h2 data-testid="favorites-box-title" title={b.name} tabIndex={-1}>
              {b.name}
            </h2>
          </section>
        ) : (
          <section key={b.id} data-box-id={b.id}>
            <h2 data-testid="box-title" title={b.name} tabIndex={-1}>
              {b.name}
            </h2>
          </section>
        ),
      )}
      <CommandLauncher services={services} role={role} actions={ctx} webSearch={webSearch} loadState={loading ? 'loading' : 'ready'} />
    </LauncherProvider>,
  );
  fireEvent.keyDown(document, { key: 'k', metaKey: true });
  return { ...utils, ctx, input: screen.getByTestId('launcher-input') as HTMLInputElement };
}

const type = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });
const optionNames = () => screen.getAllByRole('option').map((o) => o.getAttribute('aria-label') ?? o.textContent);
const live = () => screen.getByTestId('launcher-live').textContent;
const hint = () => screen.getByTestId('launcher-hint');
const selected = () => screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')!;

// AC-036 — the palette's lazy chunk, here before the first open, as it is on
// a page that has been idle once. (The open-before-it-loads path is its own
// test, in palette-lazy.test.tsx.)
beforeAll(async () => {
  await loadPalette();
});
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

describe('the frame (AC-001, AC-033)', () => {
  it('the listbox is named "Results"', () => {
    setup();
    expect(screen.getByRole('listbox')).toHaveAccessibleName('Results');
  });

  it('the placeholder names what it finds, per role and web search', () => {
    const { unmount, input } = setup();
    expect(input).toHaveAttribute('placeholder', 'Search apps, groups and actions');
    unmount();
    const web = setup({ webSearch: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' } });
    expect(web.input).toHaveAttribute('placeholder', 'Search apps, groups, actions and the web');
    web.unmount();
    const kid = setup({ role: 'kid' });
    expect(kid.input).toHaveAttribute('placeholder', 'Search your apps');
    kid.unmount();
    // AC-033 — a kid's is "Search your apps", web search or not.
    const kidWeb = setup({ role: 'kid', webSearch: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' } });
    expect(kidWeb.input).toHaveAttribute('placeholder', 'Search your apps');
  });
});

describe('sections with text (AC-006, AC-007, D-3)', () => {
  // TC-002
  it('sections in order and one keyboard list', async () => {
    const { input } = setup();
    type(input, 'dark');
    await screen.findByRole('option', { name: 'Theme: Dark' });
    const groups = within(screen.getByRole('listbox'))
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'));
    expect(groups).toEqual(['Apps', 'Actions']);
    expect(optionNames()).toEqual(['Darktable, Tools, Unknown', 'Theme: Dark']);
    expect(live()).toBe('2 results: 1 app, 1 action');
    // rank 0 selected, ↓ moves across the sections and wraps.
    expect(selected()).toHaveAttribute('data-service-id', 'darktable');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(selected()).toHaveAccessibleName('Theme: Dark');
    expect(input).toHaveAttribute('aria-activedescendant', selected().id);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(selected()).toHaveAttribute('data-service-id', 'darktable');
    fireEvent.keyDown(input, { key: 'End' });
    expect(selected()).toHaveAccessibleName('Theme: Dark');
    fireEvent.keyDown(input, { key: 'Home' });
    expect(selected()).toHaveAttribute('data-service-id', 'darktable');
  });

  it('groups come between apps and actions, and the split is announced', async () => {
    const { input } = setup();
    type(input, 'me');
    await screen.findByRole('option', { name: /^Home media, 1 app/ });
    const groups = within(screen.getByRole('listbox'))
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'));
    expect(groups[0]).toBe('Apps');
    expect(groups.indexOf('Groups')).toBeGreaterThan(0);
    expect(live()).toMatch(/^\d+ results: \d+ apps?, 2 groups, \d+ actions?$/);
  });

  it('the web row is last, after the actions, and the split names it', async () => {
    const { input } = setup({ webSearch: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' } });
    type(input, 'dark');
    await screen.findByRole('option', { name: 'Theme: Dark' });
    const options = screen.getAllByRole('option');
    expect(options[options.length - 1]).toBe(screen.getByTestId('launcher-web-row'));
    expect(live()).toBe('3 results: 1 app, 1 action and a web search');
  });
});

describe('rows (AC-008, AC-012, AC-015, D-7)', () => {
  // TC-011
  it('status words in rows, never a dot', () => {
    setup();
    const word = (id: string) =>
      screen
        .getAllByTestId('launcher-result')
        .find((r) => r.getAttribute('data-service-id') === id)!
        .querySelector('[data-testid="launcher-result-status"]')!;
    expect(word('pihole')).toHaveTextContent('✓︎ Online');
    expect(word('immich')).toHaveTextContent('▲︎ Slow');
    expect(word('sonarr')).toHaveTextContent('✕︎ Down');
    expect(word('router')).toHaveTextContent('?︎ Not monitored');
    expect(word('darktable')).toHaveTextContent('?︎ Unknown');
    for (const el of screen.getAllByTestId('launcher-result-status')) {
      expect(el.className).not.toMatch(/rounded-full|border-dashed/);
    }
    expect(screen.queryByText(/^status /)).toBeNull();
  });

  it('an app row is named "{name}, {group}, {status word}"', () => {
    setup();
    const sonarr = screen.getAllByTestId('launcher-result').find((r) => r.getAttribute('data-service-id') === 'sonarr')!;
    expect(sonarr).toHaveAccessibleName('Sonarr, Media, Down');
  });

  it('a group row shows its count and the group header’s status words', async () => {
    const { input } = setup();
    type(input, 'netw');
    const row = await screen.findByTestId('launcher-group-row');
    expect(row.tagName).toBe('DIV');
    expect(row).toHaveAttribute('role', 'option');
    expect(row).toHaveTextContent('Network');
    expect(row).toHaveTextContent('2 apps');
    expect(row).toHaveTextContent('✓︎ 1 up');
    expect(row).toHaveAccessibleName('Network, 2 apps, 1 up');
  });

  it('the Favorites box is a group named "Favorites"', async () => {
    const { input } = setup();
    type(input, 'favor');
    expect(await screen.findByRole('option', { name: /^Favorites, 1 app/ })).toBeInTheDocument();
  });

  it('an action row: icon, words, the scope word as text, and the ⏎ slot', async () => {
    const { input } = setup({ actions: appActions({ themePref: 'dark' }) });
    type(input, '>');
    const accounts = await screen.findByRole('option', { name: 'Accounts, Admin' });
    expect(accounts.tagName).toBe('DIV');
    expect(accounts.querySelector('svg')).not.toBeNull();
    expect(within(accounts).getByText('Admin').className).not.toMatch(/badge|rounded-full|border/);
    expect(screen.getByRole('option', { name: 'Theme: Dark, Current' })).toBeInTheDocument();
  });
});

describe('> for actions (AC-023, AC-010)', () => {
  it('> lists the role’s actions, and the hint says how to leave', async () => {
    const { input } = setup({ role: 'member', actions: appActions({ role: 'member', attentionAvailable: true }) });
    type(input, '>');
    await screen.findByRole('option', { name: 'Log out' });
    expect(screen.getAllByRole('option')).toHaveLength(11);
    expect(screen.queryAllByTestId('launcher-result')).toHaveLength(0);
    expect(hint()).toHaveTextContent('Actions only. Delete > to search apps.');
    expect(live()).toBe('11 results');
  });

  it('>dark is one row, selected (TC-001)', async () => {
    const { input } = setup();
    type(input, '>dark');
    const row = await screen.findByRole('option', { name: 'Theme: Dark' });
    expect(screen.getAllByRole('option')).toEqual([row]);
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(live()).toBe('1 result');
  });

  for (const role of ['member', 'kid'] as const) {
    it(`a ${role} never sees an admin action, whatever is typed`, async () => {
      const { input, container } = setup({ role, actions: appActions({ role }) });
      type(input, '>');
      await screen.findByRole('option', { name: 'Log out' });
      for (const q of ['>', 'admin', 'accounts', 'add', '>admin', '>accounts', '>add', 'settings']) {
        type(input, q);
        const text = container.textContent ?? '';
        for (const word of ['Add apps', 'Add custom app', 'Admin settings', 'Accounts']) {
          expect(text, `${role} "${q}"`).not.toContain(word);
        }
      }
    });
  }

  it('a kid’s > is exactly Theme ×3 and Log out', async () => {
    const { input } = setup({ role: 'kid', actions: appActions({ role: 'kid' }) });
    type(input, '>');
    await screen.findByRole('option', { name: 'Log out' });
    expect(optionNames()).toEqual(['Theme: System', 'Theme: Light, Current', 'Theme: Dark', 'Log out']);
  });

  it('deleting the > goes back to normal search', async () => {
    const { input } = setup();
    type(input, '>');
    await screen.findByRole('option', { name: 'Log out' });
    type(input, '');
    expect(screen.getAllByTestId('launcher-result').length).toBe(CATALOG.length);
  });
});

describe('filters (AC-017–AC-021, AC-025)', () => {
  // TC-004
  it('status filter: apps only, under their groups, in the hint and the live region', async () => {
    const { input } = setup({ webSearch: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' } });
    type(input, 'status:down');
    expect(optionNames()).toEqual(['Sonarr, Media, Down']);
    expect(screen.getByRole('group', { name: 'Media' })).toBeInTheDocument();
    expect(hint()).toHaveTextContent('Showing: Down');
    expect(live()).toBe('1 app is Down');
    expect(screen.queryByTestId('launcher-web-row')).toBeNull();

    type(input, 'status:down status:slow');
    expect(optionNames()).toEqual(['Sonarr, Media, Down', 'Immich, Home media, Slow']);
    expect(hint()).toHaveTextContent('Showing: Down, Slow');
    expect(live()).toBe('2 apps are Down or Slow');

    type(input, 'status:down status:slow son');
    expect(optionNames()).toEqual(['Sonarr, Media, Down']);
    expect(screen.queryByTestId('launcher-group-row')).toBeNull();
    expect(screen.queryByTestId('launcher-action-row')).toBeNull();
  });

  it('group: keeps that group’s apps; a quoted name with spaces works (TC-005)', () => {
    const { input } = setup();
    type(input, 'group:net');
    expect(optionNames()).toEqual(['Pi-hole, Network, Online', 'Router, Network, Not monitored']);
    expect(hint()).toHaveTextContent('Showing: apps in Network');
    type(input, 'group:"home media"');
    expect(optionNames()).toEqual(['Immich, Home media, Slow']);
  });

  it('is:favorite keeps favourites; keys combine', () => {
    const { input } = setup();
    type(input, 'is:favorite');
    expect(optionNames()).toEqual(['Plex, Media, Online']);
    expect(hint()).toHaveTextContent('Showing: favorites only');
    type(input, 'is:fav status:down');
    expect(screen.getByTestId('launcher-no-results')).toBeInTheDocument();
  });

  it('the hint line is aria-hidden and always there', () => {
    const { input } = setup();
    expect(hint()).toHaveAttribute('aria-hidden', 'true');
    expect(hint()).toHaveTextContent('Tip: > for actions · status:down · group:media · is:favorite');
    type(input, 'zzzz');
    expect(hint()).toBeInTheDocument();
  });

  it('says "Loading apps…" before the apps arrive', () => {
    setup({ services: [], loading: true });
    expect(hint()).toHaveTextContent('Loading apps…');
  });
});

describe('completing a filter (AC-024, D-9)', () => {
  it('status: lists the five values with counts', () => {
    const { input } = setup();
    type(input, 'status:');
    const rows = screen.getAllByTestId('launcher-value-row');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual([
      'status:down, 1 app',
      'status:slow, 1 app',
      'status:online, 2 apps',
      'status:unmonitored, 1 app',
      'status:unknown, 1 app',
    ]);
    expect(hint()).toHaveTextContent('Pick a status, or keep typing it.');
  });

  it('group: lists the groups in page order; Enter fills it in and keeps the caret', () => {
    const { input } = setup();
    type(input, 'group:');
    const labels = screen.getAllByTestId('launcher-value-row').map((r) => r.querySelector('[data-testid="launcher-row-label"]')!.textContent);
    expect(labels).toEqual(['group:Favorites', 'group:Media', 'group:"Home media"', 'group:Network', 'group:Tools']);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('group:network ');
    expect(document.activeElement).toBe(input);
    expect(screen.getByTestId('launcher-modal')).toBeInTheDocument();
    expect(optionNames()).toEqual(['Pi-hole, Network, Online', 'Router, Network, Not monitored']);
  });

  it('a tap on a value fills it in too', () => {
    const { input } = setup();
    type(input, 'status:do');
    fireEvent.click(screen.getByTestId('launcher-value-row'));
    expect(input.value).toBe('status:down ');
    expect(document.activeElement).toBe(input);
  });
});

describe('honest no-results (AC-022, §6.2)', () => {
  // TC-006
  const cases: [string, string, string | null][] = [
    ['zzzz', 'No apps, groups or actions match “zzzz”.', 'Try part of a name, a group, or > for actions.'],
    ['status:sleepy', 'homepad doesn’t know the status “sleepy”.', 'Use down, slow, online, unmonitored or unknown.'],
    ['group:xyz', 'There’s no group called “xyz”.', 'Type group: to see your groups.'],
    ['is:pinned', 'homepad doesn’t know “is:pinned”.', 'Use is:favorite.'],
    ['>xyz', 'No actions match “xyz”.', null],
    ['status:down plex', 'No Down apps match “plex”.', null],
  ];
  for (const [q, title, line] of cases) {
    it(`no-results copy per case: ${q}`, async () => {
      const { input } = setup();
      type(input, q);
      const empty = await screen.findByTestId('launcher-no-results');
      expect(empty).toHaveTextContent(title);
      if (line) expect(empty).toHaveTextContent(line);
      expect(live()).toBe(title);
      expect(screen.queryAllByRole('option')).toHaveLength(0);
    });
  }

  it('the bad filter’s words are in the hint line', () => {
    const { input } = setup();
    type(input, 'status:sleepy');
    expect(hint()).toHaveTextContent('Unknown status “sleepy”');
    type(input, 'group:xyz');
    expect(hint()).toHaveTextContent('There’s no group “xyz”.');
  });

  it('nothing down, nothing slow, no favourites', () => {
    const calm = [svc({ id: 'a', name: 'Alpha', ...inCat('cat-media') })];
    const { input } = setup({ services: calm });
    type(input, 'status:down');
    expect(screen.getByTestId('launcher-no-results')).toHaveTextContent('Nothing is down.');
    expect(screen.getByTestId('launcher-no-results')).toHaveTextContent('Every monitored app answered its last check.');
    type(input, 'status:slow');
    expect(screen.getByTestId('launcher-no-results')).toHaveTextContent('Nothing is slow.');
    type(input, 'is:favorite');
    expect(screen.getByTestId('launcher-no-results')).toHaveTextContent('You have no favourites yet.');
    expect(screen.getByTestId('launcher-no-results')).toHaveTextContent('Use Arrange apps to star the apps you use most.');
  });
});

describe('picking a group or an action (AC-013, AC-016, D-11)', () => {
  // TC-007
  it('jumps to the group: closes, scrolls its heading into view and focuses it', async () => {
    const { input } = setup();
    type(input, 'netw');
    await screen.findByTestId('launcher-group-row');
    // Apps first (D-3): Pi-hole and Router, then the Network group.
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(selected()).toBe(screen.getByTestId('launcher-group-row'));
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.queryByTestId('launcher-modal')).toBeNull();
    const heading = screen.getByTitle('Network');
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(heading.scrollIntoView).toHaveBeenCalled();
  });

  it('jumps to the Favorites box', async () => {
    const { input } = setup();
    type(input, 'favor');
    const row = await screen.findByRole('option', { name: /^Favorites/ });
    fireEvent.click(row);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('favorites-box-title')));
  });

  it('closes, then runs the action', async () => {
    const { input, ctx } = setup();
    type(input, 'my settings');
    const row = await screen.findByRole('option', { name: 'My settings' });
    expect(row).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.queryByTestId('launcher-modal')).toBeNull();
    await waitFor(() => expect(ctx.openMySettings).toHaveBeenCalledTimes(1));
  });

  it('an action that fails says so; nothing escapes', async () => {
    const actions = appActions({
      openMySettings: vi.fn(() => {
        throw new Error('boom');
      }),
      logout: vi.fn(async () => Promise.reject(new Error('offline'))) as unknown as () => void,
    });
    const { input } = setup({ actions });
    // A throw…
    type(input, '>my settings');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('launcher-announce')).toHaveTextContent('That didn’t work. Try again.'));
    // …and a rejection.
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    const again = screen.getByTestId('launcher-input') as HTMLInputElement;
    type(again, '>log out');
    fireEvent.keyDown(again, { key: 'Enter' });
    expect(screen.getByTestId('launcher-announce')).toBeEmptyDOMElement();
    await waitFor(() => expect(screen.getByTestId('launcher-announce')).toHaveTextContent('That didn’t work. Try again.'));
    expect(actions.logout).toHaveBeenCalledTimes(1);
  });

  it('a click on an action runs it', async () => {
    const { input, ctx } = setup();
    type(input, '>log');
    fireEvent.click(await screen.findByRole('option', { name: 'Log out' }));
    await waitFor(() => expect(ctx.logout).toHaveBeenCalledTimes(1));
  });

  // TC-010
  it('says the refresh outcome in the Health card’s words', async () => {
    const actions = appActions({ refresh: vi.fn(async () => 'unreachable' as const) });
    const { input } = setup({ actions });
    type(input, '>refresh');
    await screen.findByRole('option', { name: 'Refresh status' });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('launcher-announce')).toHaveTextContent(REFRESH_WORDS.unreachable));
    expect(screen.getByTestId('launcher-announce')).toHaveAttribute('aria-live', 'polite');
  });
});

describe('the empty box (AC-026, AC-027)', () => {
  it('empty box is favorites then groups, no recent', () => {
    setup();
    const groups = within(screen.getByRole('listbox'))
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'));
    expect(groups).toEqual(['Favorites', 'Media', 'Home media', 'Network', 'Tools']);
    expect(screen.queryByRole('group', { name: /recent/i })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Actions' })).toBeNull();
    expect(screen.queryAllByTestId('launcher-action-row')).toHaveLength(0);
  });

  // TC-008
  it('nothing recorded: picking an app, a group and an action writes no storage key', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { input, ctx } = setup();
    const before = Object.keys(localStorage).sort();

    // an app
    type(input, 'sonarr');
    fireEvent.keyDown(input, { key: 'Enter' });
    // a group
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    type(screen.getByTestId('launcher-input') as HTMLInputElement, 'netw');
    fireEvent.click(screen.getByTestId('launcher-group-row'));
    // an action
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    type(screen.getByTestId('launcher-input') as HTMLInputElement, '>my settings');
    await screen.findByRole('option', { name: 'My settings' });
    fireEvent.keyDown(screen.getByTestId('launcher-input'), { key: 'Enter' });
    await waitFor(() => expect(ctx.openMySettings).toHaveBeenCalled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(setItem).not.toHaveBeenCalled();
    expect(Object.keys(localStorage).sort()).toEqual(before);
    // and the next open is the same empty box
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    expect(screen.queryByRole('group', { name: /recent/i })).toBeNull();
    expect(screen.getAllByTestId('launcher-result')).toHaveLength(CATALOG.length);
  });
});

describe('the groups are the boxes on the page (AC-015, AC-016)', () => {
  it('a renamed box is offered by its new name, in the page’s order', () => {
    const boxes = [
      { id: 'cat-net', name: 'Network' },
      { id: 'cat-media', name: 'Movies' },
    ];
    const { input } = setup({ boxes });
    type(input, 'group:');
    const labels = screen.getAllByTestId('launcher-value-row').map((r) => r.querySelector('[data-testid="launcher-row-label"]')!.textContent);
    expect(labels).toEqual(['group:Network', 'group:Movies']);
    type(input, 'group:mov');
    expect(optionNames()).toEqual(['Plex, Media, Online', 'Sonarr, Media, Down']);
    type(input, 'group:media');
    expect(screen.getByTestId('launcher-no-results')).toHaveTextContent('There’s no group called “media”.');
  });

  it('a filtered app whose box the page doesn’t draw still lists, under its category', () => {
    // "Show only these" leaves only boxes with something down; Home media's
    // box is gone, its slow app is not.
    const { input } = setup({ boxes: PAGE.filter((b) => b.id !== 'cat-home' && b.id !== '__favorites__') });
    type(input, 'status:slow');
    expect(optionNames()).toEqual(['Immich, Home media, Slow']);
    expect(screen.getByRole('group', { name: 'Home media' })).toBeInTheDocument();
    expect(live()).toBe('1 app is Slow');
    type(input, 'status:down status:slow');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(live()).toBe('2 apps are Down or Slow');
  });

  it('a box the page doesn’t draw (Favorites under "Show only these") is not offered', () => {
    const { input } = setup({ boxes: PAGE.filter((b) => b.id !== '__favorites__') });
    type(input, 'favor');
    expect(screen.queryByTestId('launcher-group-row')).toBeNull();
  });

  it('before the grid draws, the groups come from the apps', () => {
    const { input } = setup({ boxes: null });
    type(input, 'group:');
    const labels = screen.getAllByTestId('launcher-value-row').map((r) => r.querySelector('[data-testid="launcher-row-label"]')!.textContent);
    expect(labels).toEqual(['group:Favorites', 'group:Media', 'group:"Home media"', 'group:Network', 'group:Tools']);
  });
});

describe('odd input', () => {
  it('status:constructor is an unknown status, not a crash', () => {
    const { input } = setup();
    for (const q of ['status:constructor', 'status:__proto__ ', 'status:toString']) {
      type(input, q);
      expect(screen.getByTestId('launcher-no-results')).toHaveTextContent('homepad doesn’t know the status');
    }
  });

  it('a click on an app row opens it and closes the palette, as Enter does', () => {
    setup();
    const row = screen.getAllByTestId('launcher-result')[0];
    row.addEventListener('click', (e) => e.preventDefault()); // no navigation in jsdom
    fireEvent.click(row);
    expect(screen.queryByTestId('launcher-modal')).toBeNull();
  });
});

describe('a status the client does not know', () => {
  it('reads Unknown', () => {
    setup({ services: [svc({ id: 'x', name: 'X', ...inCat('cat-media'), status: 'WEIRD' as ServiceStatus })] });
    expect(screen.getByTestId('launcher-result-status')).toHaveTextContent('?︎ Unknown');
  });
});
