// SPEC-health-triage §4.3, §4.4 — Home wires the health chips to the grid:
// a chip press locates the tile; "Show only these" filters the grid for the
// session, with its bar, its off rules (driven by StatusBar's own verdict,
// never re-derived here), its announcements and its focus moves (TC-012,
// TC-013, TC-014, TC-027).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import * as api from '../api';
import type { Category, Service, ServiceStatus, User } from '../api';
import type { WidgetsInfo } from '../widgets/widgetsInfo';

// A cold import of a lazy chunk is the slowest single step these tests
// wait on (SettingsPanel, #799). Load it once up front so the first test
// doesn't pay for it inside its findBy budget (src/test/asyncTimeout.ts).
beforeAll(async () => {
  await import('../library/SettingsPanel');
});

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(real)) out[k] = typeof v === 'function' ? vi.fn() : v;
  return out;
});

const ADMIN: User = { id: 'u1', email: 'a@example.com', role: 'admin', themePref: 'light', densityPref: 'compact', hiddenWidgets: [] };
const KID: User = {
  id: 'k1',
  email: '',
  role: 'kid',
  themePref: 'light',
  name: 'Maya',
  displayName: 'Maya',
  densityPref: 'large',
  hiddenWidgets: [],
};

const CATS: Category[] = [
  { id: 'c1', name: 'Media', sortIndex: 0 },
  { id: 'c2', name: 'Games', sortIndex: 1 },
];
const s = (id: string, categoryId: string, status: ServiceStatus): Service => ({
  id,
  slug: id,
  name: id[0].toUpperCase() + id.slice(1),
  description: '',
  url: `https://${id}.example.com`,
  icon: '',
  status,
  favorite: false,
  iconLight: false,
  iconDark: false,
  categoryId,
  categoryName: categoryId === 'c1' ? 'Media' : 'Games',
});
const fleet = (over: Record<string, ServiceStatus> = {}) =>
  [s('sonarr', 'c1', 'DOWN'), s('radarr', 'c1', 'DOWN'), s('plex', 'c1', 'UP'), s('steam', 'c2', 'UP')].map((x) =>
    over[x.id] ? { ...x, status: over[x.id] } : x,
  );

const INFO: WidgetsInfo = {
  clock: { enabled: false, hour12: null },
  weather: { enabled: false, state: 'loading', asOf: null, place: '', units: 'c' },
  search: { enabled: false, name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' },
};

let fetchCalls: string[] = [];
function serve(user: User, services: Service[]) {
  vi.mocked(api.me).mockResolvedValue(user);
  vi.mocked(api.authConfig).mockResolvedValue({ oidcEnabled: false, registration: 'invite_only', setupNeeded: false });
  vi.mocked(api.systemConfig).mockResolvedValue({ showUptimeDisplay: true, statusDegradedMs: 1000 });
  vi.mocked(api.categories).mockResolvedValue(CATS);
  vi.mocked(api.services).mockResolvedValue(services);
  vi.mocked(api.servicesWithStatus).mockResolvedValue({ status: 200, services });
  vi.mocked(api.getCollapsedCategories).mockResolvedValue([]);
  vi.mocked(api.setCollapsedCategories).mockResolvedValue(true);
  fetchCalls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      fetchCalls.push(url);
      if (url === '/api/widgets/info') return new Response(JSON.stringify(INFO), { status: 200 });
      return new Response('{}', { status: 200 });
    }),
  );
}

// A poll: the provider re-reads on returning to the tab.
async function poll(services: Service[]) {
  vi.mocked(api.servicesWithStatus).mockResolvedValue({ status: 200, services });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function boot() {
  render(<App />);
  await screen.findAllByTestId('tool-link');
  await screen.findByTestId('health-attention');
}
const tiles = () =>
  Array.from(document.querySelectorAll('[data-testid="app-grid"] .app-grid-tool-wrap')).map(
    (el) => (el as HTMLElement).dataset.serviceId,
  );
const said = () => screen.getByTestId('attention-filter-announce').textContent;
const toggle = () => screen.getByTestId('health-attention-only');

describe('locate (§4.3)', () => {
  it('a chip press focuses that tile in the grid', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(screen.getByRole('button', { name: /^Go to Sonarr/ }));
    const wrap = document.querySelector('[data-testid="app-grid"] [data-service-id="sonarr"]')!;
    await waitFor(() => expect(wrap.querySelector('[data-testid="tool-link"]')).toHaveFocus());
    expect(wrap).toHaveClass('is-located');
  });
});

describe('"Show only these" (AC-014, AC-015, TC-012)', () => {
  it('on: only the down tiles and the bar; "Show all apps": everything back, announced, focus on the switch', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(tiles().sort()).toEqual(['radarr', 'sonarr']);
    const bar = screen.getByTestId('attention-filter-banner');
    expect(bar).toHaveTextContent('Showing only apps that need attention.');
    // Said in the announcer that was already there (§14a), not by the bar.
    expect(said()).toBe('Showing only apps that need attention.');
    fireEvent.click(screen.getByRole('button', { name: 'Show all apps' }));
    expect(tiles().sort()).toEqual(['plex', 'radarr', 'sonarr', 'steam']);
    expect(screen.queryByTestId('attention-filter-banner')).toBeNull();
    expect(said()).toBe('Showing all apps.');
    expect(toggle()).toHaveFocus();
  });

  it('the switch again turns it off: "Showing all apps."', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(said()).toBe('Showing all apps.');
    expect(tiles()).toHaveLength(4);
  });

  it('attention reaches 0 on a poll: off, "Everything is back up.", focus from the switch to the headline (TC-027)', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    toggle().focus();
    await poll(fleet({ sonarr: 'UP', radarr: 'UP' }));
    await waitFor(() => expect(said()).toBe('Everything is back up. Showing all apps.'));
    expect(screen.queryByTestId('attention-filter-banner')).toBeNull();
    expect(tiles()).toHaveLength(4);
    expect(screen.getByTestId('health-headline')).toHaveFocus();
  });

  it('STALE: off, "Status is out of date.", focus from "Show all apps" to the headline (TC-027)', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    screen.getByRole('button', { name: 'Show all apps' }).focus();
    const real = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(real + 16 * 60_000);
    await waitFor(() => expect(said()).toBe('Status is out of date. Showing all apps.'));
    expect(screen.getByTestId('health-headline')).toHaveTextContent('Status is 16 minutes old');
    expect(tiles()).toHaveLength(4);
    expect(screen.getByTestId('health-headline')).toHaveFocus();
  });

  it('not monitored: off, with its own words (never "Everything is back up")', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    await poll(fleet({ sonarr: 'NOT_MONITORED', radarr: 'NOT_MONITORED', plex: 'NOT_MONITORED', steam: 'NOT_MONITORED' }));
    await waitFor(() => expect(said()).toBe('Status is not being checked. Showing all apps.'));
    expect(screen.getByTestId('health-headline')).toHaveTextContent('Status is not being checked');
  });

  it('arranging turns it off with no announcement, and hides the switch', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    fireEvent.click((await screen.findByTestId('settings-gear')));
    await screen.findByTestId('gear-menu');
    fireEvent.click(await screen.findByTestId('gear-edit-dashboard'));
    await waitFor(() => expect(screen.queryByTestId('attention-filter-banner')).toBeNull());
    expect(screen.queryByTestId('health-attention-only')).toBeNull();
    expect(said()).toBe('');
    expect(tiles()).toHaveLength(4);
  });

  it('hiding the health widget turns it off: "Showing all apps."', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    fireEvent.click((await screen.findByTestId('user-menu-trigger')));
    await screen.findByTestId('user-menu');
    fireEvent.click(await screen.findByTestId('menu-my-settings'));
    fireEvent.click(await screen.findByTestId('setting-widget-health'));
    await waitFor(() => expect(screen.queryByTestId('widget-health')).toBeNull());
    expect(said()).toBe('Showing all apps.');
    expect(screen.queryByTestId('attention-filter-banner')).toBeNull();
  });

  it('focus elsewhere when it turns off is not moved (TC-027)', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    const gear = (await screen.findByTestId('settings-gear'));
    gear.focus();
    await poll(fleet({ sonarr: 'UP', radarr: 'UP' }));
    await waitFor(() => expect(said()).toBe('Everything is back up. Showing all apps.'));
    expect(gear).toHaveFocus();
  });

  it('focus on a tile that recovers comes back to that tile in the full grid', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    const linkOf = (id: string) =>
      document.querySelector(`[data-testid="app-grid"] [data-service-id="${id}"] [data-testid="tool-link"]`) as HTMLElement | null;
    linkOf('sonarr')!.focus();
    await poll(fleet({ sonarr: 'UP', radarr: 'UP' }));
    await waitFor(() => expect(said()).toBe('Everything is back up. Showing all apps.'));
    expect(linkOf('sonarr')).toHaveFocus();
  });
});

describe('focus recovery forgets a tile the user left (review of #797)', () => {
  it('tile focused then left: when it recovers and the grid comes back, focus does not jump to it', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    const link = document.querySelector('[data-testid="app-grid"] [data-service-id="sonarr"] [data-testid="tool-link"]') as HTMLElement;
    link.focus();
    link.blur();
    await act(async () => {
      await Promise.resolve();
    });
    await poll(fleet({ sonarr: 'UP', radarr: 'UP' }));
    await waitFor(() => expect(said()).toBe('Everything is back up. Showing all apps.'));
    expect(document.body).toHaveFocus();
  });
});

describe('arranging and locate (review of #797)', () => {
  it('starting to arrange with focus in the bar does not pull focus to the headline', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    const showAll = screen.getByRole('button', { name: 'Show all apps' });
    showAll.focus();
    fireEvent.click((await screen.findByTestId('settings-gear')));
    await screen.findByTestId('gear-menu');
    const item = await screen.findByTestId('gear-edit-dashboard');
    showAll.focus();
    fireEvent.click(item);
    await screen.findByTestId('edit-mode-banner');
    expect(screen.queryByTestId('attention-filter-banner')).toBeNull();
    expect(screen.getByTestId('health-headline')).not.toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });

  // Review of #831 — with no Done button (a member arranging), focus goes to
  // the first box on the page, which is the Favorites box when it shows.
  it('a member starts arranging from the bar: focus goes to the Favorites title, the first box', async () => {
    serve({ ...ADMIN, role: 'member' }, fleet().map((x) => (x.id === 'steam' ? { ...x, favorite: true } : x)));
    await boot();
    fireEvent.click(toggle());
    const showAll = screen.getByRole('button', { name: 'Show all apps' });
    fireEvent.click((await screen.findByTestId('settings-gear')));
    await screen.findByTestId('gear-menu');
    const item = await screen.findByTestId('gear-edit-dashboard');
    showAll.focus();
    fireEvent.click(item);
    await waitFor(() => expect(screen.queryByTestId('attention-filter-banner')).toBeNull());
    expect(screen.queryByTestId('exit-edit-mode')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('favorites-box-title')).toHaveFocus());
  });

  it('a chip pressed while arranging scrolls to the tile and leaves focus on the chip', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click((await screen.findByTestId('settings-gear')));
    await screen.findByTestId('gear-menu');
    fireEvent.click(await screen.findByTestId('gear-edit-dashboard'));
    await screen.findByTestId('edit-mode-banner');
    const chip = screen.getByRole('button', { name: /^Go to Sonarr/ });
    chip.focus();
    vi.mocked(Element.prototype.scrollIntoView).mockClear();
    fireEvent.click(chip);
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
    expect(chip).toHaveFocus();
  });

  it('pressing the same chip twice locates twice', async () => {
    serve(ADMIN, fleet());
    await boot();
    const link = () =>
      document.querySelector('[data-testid="app-grid"] [data-service-id="sonarr"] [data-testid="tool-link"]') as HTMLElement;
    fireEvent.click(screen.getByRole('button', { name: /^Go to Sonarr/ }));
    await waitFor(() => expect(link()).toHaveFocus());
    link().blur();
    fireEvent.click(screen.getByRole('button', { name: /^Go to Sonarr/ }));
    await waitFor(() => expect(link()).toHaveFocus());
  });
});

describe('never stored (AC-016, TC-013)', () => {
  it('toggling writes nothing to storage, the URL or the server', async () => {
    serve(ADMIN, fleet());
    await boot();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const push = vi.spyOn(history, 'pushState');
    const replace = vi.spyOn(history, 'replaceState');
    const before = fetchCalls.length;
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Show all apps' }));
    await new Promise((r) => setTimeout(r, 700));
    const writes = setItem.mock.calls.map((c) => c[0]).filter((k) => k !== 'homepad.gridShape' && k !== 'homepad:health-attention');
    expect(writes).toEqual([]);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(fetchCalls.length).toBe(before);
    expect(api.setCollapsedCategories).not.toHaveBeenCalled();
  });
});

describe('polls go on while filtered (AC-017, TC-014)', () => {
  it('focus on a tile that recovers while others stay down moves to the first tile left', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    const linkOf = (id: string) =>
      document.querySelector(`[data-testid="app-grid"] [data-service-id="${id}"] [data-testid="tool-link"]`) as HTMLElement | null;
    linkOf('sonarr')!.focus();
    await poll(fleet({ sonarr: 'UP' }));
    await waitFor(() => expect(tiles()).toEqual(['radarr']));
    expect(linkOf('radarr')).toHaveFocus();
  });

  it('a recovered tile leaves, a new outage joins', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    expect(tiles().sort()).toEqual(['radarr', 'sonarr']);
    await poll(fleet({ sonarr: 'UP', steam: 'DOWN' }));
    await waitFor(() => expect(tiles().sort()).toEqual(['radarr', 'steam']));
    expect(screen.getByTestId('attention-filter-banner')).toBeInTheDocument();
  });
});

describe('kids (AC-020)', () => {
  it('a kid with health shown gets chips and no switch', async () => {
    serve(KID, fleet());
    await boot();
    expect(screen.getAllByTestId('health-attention-chip').length).toBe(2);
    expect(screen.queryByTestId('health-attention-only')).toBeNull();
  });
});

// #812 — a box title in the filtered grid whose box goes when its last tile
// recovers: focus stays in the grid, never <body>.
describe('focus on a box title the filtered grid removes (#812)', () => {
  const titleOf = (boxId: string) =>
    document.querySelector(`[data-box-id="${boxId}"] [data-testid="box-title"]`) as HTMLElement | null;
  const linkOf = (id: string) =>
    document.querySelector(`[data-testid="app-grid"] [data-service-id="${id}"] [data-testid="tool-link"]`) as HTMLElement | null;

  it('others still down: focus goes to the first tile left', async () => {
    serve(ADMIN, fleet({ steam: 'DOWN' }));
    await boot();
    fireEvent.click(toggle());
    titleOf('c2')!.focus();
    await poll(fleet());
    await waitFor(() => expect(titleOf('c2')).toBeNull());
    expect(linkOf('sonarr')).toHaveFocus();
  });

  it('none left: focus goes back to that title once the full grid draws it', async () => {
    serve(ADMIN, fleet());
    await boot();
    fireEvent.click(toggle());
    titleOf('c1')!.focus();
    await poll(fleet({ sonarr: 'UP', radarr: 'UP' }));
    await waitFor(() => expect(said()).toBe('Everything is back up. Showing all apps.'));
    expect(titleOf('c1')).toHaveFocus();
  });

  // #814 review — a tile that recovers while filtered: focus goes to the
  // first tile left in its own box, not the first tile in the grid.
  it("a focused tile recovers: focus goes to the first tile left in its box", async () => {
    // Filtered: Media (Sonarr, Radarr), Games (Steam, Epic).
    serve(ADMIN, [...fleet({ steam: 'DOWN' }), s('epic', 'c2', 'DOWN')]);
    await boot();
    fireEvent.click(toggle());
    linkOf('epic')!.focus();
    await poll([...fleet({ steam: 'DOWN' }), s('epic', 'c2', 'UP')]);
    await waitFor(() => expect(linkOf('epic')).toBeNull());
    expect(linkOf('steam')).toHaveFocus();
  });
});
