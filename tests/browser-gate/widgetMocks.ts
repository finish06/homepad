import { type Page, type Route } from '@playwright/test';
import { settingsBody } from '../../src/test/serverSettingsFixture';

// SPEC-status-widgets — a mocked homepad-api for the widget surfaces, shared by
// tests/browser-gate and tests/e2e. It mirrors the contract the API PR ships:
//   - GET /api/services carries `widget` (typed numbers only), never for a kid;
//   - GET /api/widgets/info is the session read of clock, weather, health
//     (SPEC-health-widget) and search;
//   - GET /api/me carries hiddenWidgets (and the old showHealthBar /
//     showWidgets worked out from it, as the API does until 19.0.0);
//   - the admin routes carry the widget's address and username, and NEVER its
//     key (write-only, AC-003) — `hasSecret` only.
//
// The admin routes answer with the full admin payload whatever the session's
// role. The real API 403s a non-admin there; answering anyway is deliberate, so
// that a non-admin UI that asked for them would receive the sentinels below
// and the leak test (no-widget-leak.spec.ts) would catch it.

export const WIDGET_ADDRESS = 'http://jellyfin-sentinel.home.arpa:8096';
export const WIDGET_USERNAME = 'widget-user-sentinel';
export const WIDGET_KEY = 'wk-sentinel-5d1f9c2a';

type Role = 'admin' | 'member' | 'kid';

const now = () => new Date().toISOString();
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

const count = (key: string, label: string, value: number) => ({ key, label, unit: 'count', value });

function service(id: string, name: string, categoryId: string, widget?: unknown) {
  return {
    id,
    slug: id,
    name,
    description: '',
    url: `https://${id}.example.com`,
    icon: '',
    status: 'UP',
    favorite: false,
    iconLight: false,
    iconDark: false,
    categoryId,
    categoryName: categoryId === 'c-media' ? 'Media' : 'Tools',
    responseTimeMs: 41,
    ...(widget ? { widget } : {}),
  };
}

export function widgetCatalog() {
  const categories = [
    { id: 'c-media', name: 'Media', sortIndex: 0, gridWidth: 8 },
    { id: 'c-tools', name: 'Tools', sortIndex: 1, gridWidth: 8 },
  ];
  const services = [
    service('jellyfin', 'Jellyfin', 'c-media', {
      kind: 'jellyfin',
      state: 'ok',
      asOf: now(),
      fields: [count('playing', 'playing', 2), count('movies', 'movies', 1204), count('series', 'shows', 86)],
    }),
    // A plain tile between widget tiles, so a grid row mixes the two (AC-008).
    service('gitea', 'Gitea', 'c-media'),
    service('sonarr', 'Sonarr', 'c-media', {
      kind: 'sonarr',
      state: 'ok',
      asOf: now(),
      fields: [count('upcoming', 'this week', 3), count('queued', 'in queue', 1), count('missing', 'missing', 12)],
    }),
    service('radarr', 'Radarr', 'c-media', {
      kind: 'radarr',
      state: 'stale',
      asOf: ago(12),
      fields: [count('upcoming', 'this week', 1), count('queued', 'in queue', 0), count('missing', 'missing', 4)],
    }),
    service('grafana', 'Grafana', 'c-tools'),
    service('vault', 'Vault', 'c-tools'),
  ];
  return { services, categories };
}

export const INFO_ON = {
  health: { enabled: true },
  clock: { enabled: true, hour12: false },
  weather: {
    enabled: true,
    state: 'ok',
    asOf: now(),
    place: 'Rotterdam',
    units: 'c',
    temp: 7.7,
    high: 9,
    low: 2.8,
    condition: 'cloudy',
    isDay: true,
  },
  search: { enabled: true, name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' },
};

export const INFO_OFF = {
  health: { enabled: true },
  clock: { enabled: false, hour12: null },
  weather: { enabled: false, state: 'loading', asOf: null, place: '', units: 'c' },
  search: { enabled: false, name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' },
};

const KINDS = {
  secretKeySet: true,
  kinds: [
    {
      kind: 'jellyfin',
      label: 'Jellyfin',
      auth: 'api_key',
      match: ['jellyfin'],
      help: 'In Jellyfin: Dashboard → API Keys → +.',
      fields: [
        { key: 'playing', label: 'playing', unit: 'count', default: true },
        { key: 'movies', label: 'movies', unit: 'count', default: true },
        { key: 'series', label: 'shows', unit: 'count', default: true },
        { key: 'episodes', label: 'episodes', unit: 'count', default: false },
        { key: 'songs', label: 'songs', unit: 'count', default: false },
        { key: 'books', label: 'books', unit: 'count', default: false },
      ],
    },
    {
      kind: 'sonarr',
      label: 'Sonarr',
      auth: 'api_key',
      match: ['sonarr'],
      help: 'In Sonarr: Settings → General → API Key.',
      fields: [
        { key: 'upcoming', label: 'this week', unit: 'count', default: true },
        { key: 'queued', label: 'in queue', unit: 'count', default: true },
        { key: 'missing', label: 'missing', unit: 'count', default: true },
      ],
    },
  ],
};

export type WidgetMock = {
  // Every /api/* response body the page received, with its path.
  responses: { method: string; path: string; body: string }[];
  puts: Record<string, unknown>[];
  tests: Record<string, unknown>[];
  settings: Record<string, unknown>[];
  info: typeof INFO_ON | typeof INFO_OFF;
  // SPEC-health-triage — change what the next GET /api/services serves (a poll).
  setServices: (fn: (list: ServiceRow[]) => ServiceRow[]) => void;
};

export type ServiceRow = { id: string; name: string; status: string; [k: string]: unknown };

// SPEC-health-triage — a service that is down since `min` minutes ago (the
// newest success then), or slow at `ms`; spread over a catalog row.
export const downFor = (min: number) => ({
  status: 'DOWN',
  uptimeChecks: [
    { success: true, timestamp: new Date(Date.now() - min * 60_000).toISOString() },
    { success: false, timestamp: new Date().toISOString() },
  ],
});
export const slowAt = (ms: number) => ({ status: 'DEGRADED', responseTimeMs: ms });

export async function mockWidgets(
  page: Page,
  opts: {
    role?: Role;
    density?: 'large' | 'compact' | 'list';
    info?: typeof INFO_ON | typeof INFO_OFF;
    // SPEC-health-widget — the person's hidden list. Defaults: a kid hides
    // health, an adult hides nothing.
    hiddenWidgets?: string[];
    // The Jellyfin tile's saved widget, as the admin GET returns it.
    savedWidget?: boolean;
    // Another page's mock whose household settings this page reads, so one
    // test can drive the admin and a member as one household.
    household?: WidgetMock;
    // SPEC-health-triage — reshape the served catalog (statuses, more apps).
    services?: (list: ServiceRow[]) => ServiceRow[];
  } = {},
): Promise<WidgetMock> {
  const role = opts.role ?? 'member';
  const catalog = widgetCatalog();
  const { categories } = catalog;
  let services: ServiceRow[] = opts.services ? opts.services(catalog.services) : catalog.services;
  let saved = opts.savedWidget
    ? {
        kind: 'jellyfin',
        address: WIDGET_ADDRESS,
        username: WIDGET_USERNAME,
        hasSecret: true,
        fields: ['playing', 'movies', 'series'],
        intervalS: 60,
        insecureTls: false,
        enabled: true,
        state: 'ok',
        error: '',
        lastOkAt: now(),
        lastCheckAt: now(),
      }
    : null;
  const state: WidgetMock = {
    responses: [],
    puts: [],
    tests: [],
    settings: [],
    info: opts.info ?? INFO_OFF,
    setServices: (fn) => {
      services = fn(services);
    },
  };

  if (opts.density) {
    await page.addInitScript((d) => localStorage.setItem('homepad:tile-density', d), opts.density);
  }

  let hidden = opts.hiddenWidgets ?? (role === 'kid' ? ['health'] : []);
  const base =
    role === 'kid'
      ? { id: 'k-maya', email: '', role: 'kid', themePref: 'light', name: 'Maya', displayName: 'Maya', densityPref: 'large' }
      : {
          id: role === 'admin' ? 'u-admin' : 'u-nani',
          email: role === 'admin' ? 'admin@example.com' : 'nani@example.com',
          role,
          themePref: 'light',
          densityPref: opts.density ?? 'compact',
        };
  // The old fields, worked out from the list the way the API does (§4.3).
  const userView = () => ({
    ...base,
    hiddenWidgets: hidden,
    showHealthBar: !hidden.includes(role === 'kid' ? 'health' : 'healthDetails'),
    showWidgets: !(hidden.includes('clock') && hidden.includes('weather') && hidden.includes('tiles')),
  });

  const reply = (route: Route, path: string, body: unknown, status = 200) => {
    const text = body === undefined ? '' : JSON.stringify(body);
    state.responses.push({ method: route.request().method(), path, body: text });
    return route.fulfill({ status, contentType: 'application/json', body: text });
  };

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    const widgetMatch = path.match(/^\/api\/services\/([^/]+)\/widget(\/test)?$/);

    if (path === '/api/me' && method === 'GET') return reply(route, path, userView());
    if (path === '/api/me' && method === 'PATCH') {
      const body = req.postDataJSON() as { hiddenWidgets?: string[] };
      if (Array.isArray(body.hiddenWidgets)) hidden = body.hiddenWidgets;
      return reply(route, path, { ...userView(), ...body, hiddenWidgets: hidden });
    }
    if (path === '/api/auth/config') return reply(route, path, { oidcEnabled: false });
    if (path === '/api/system/config') return reply(route, path, { showUptimeDisplay: true, statusDegradedMs: 1000 });
    if (path === '/api/services') {
      // Q3 (a) — a kid never receives widget data.
      const out =
        role === 'kid'
          ? services.map((s) => {
              const c: Record<string, unknown> = { ...s };
              delete c.widget;
              return c;
            })
          : services;
      return reply(route, path, { services: out });
    }
    if (path === '/api/categories') return reply(route, path, { categories });
    if (path === '/api/me/collapsed-categories') return reply(route, path, { collapsed: [] });
    if (path === '/api/widgets/info') {
      const info = (opts.household ?? state).info;
      const search = role === 'admin' ? { ...info.search, kids: false } : info.search;
      return reply(route, path, { ...info, search });
    }
    if (path === '/api/admin/widgets/kinds') return reply(route, path, KINDS);
    if (widgetMatch && widgetMatch[2]) {
      const body = req.postDataJSON() as Record<string, unknown>;
      state.tests.push(body);
      return reply(route, path, {
        ok: true,
        version: '10.10.3',
        fields: [count('playing', 'playing', 0), count('movies', 'movies', 1204)],
      });
    }
    if (widgetMatch && method === 'GET') {
      if (widgetMatch[1] !== 'jellyfin' || !saved) return reply(route, path, undefined, 404);
      return reply(route, path, saved);
    }
    if (widgetMatch && method === 'PUT') {
      const body = req.postDataJSON() as Record<string, unknown>;
      state.puts.push(body);
      // Write-only: the reply never carries the key back.
      saved = {
        kind: String(body.kind),
        address: String(body.address ?? ''),
        username: String(body.username ?? ''),
        hasSecret: typeof body.secret === 'string' ? body.secret !== '' : !!saved?.hasSecret,
        fields: body.fields as string[],
        intervalS: Number(body.intervalS),
        insecureTls: !!body.insecureTls,
        enabled: true,
        state: 'loading',
        error: '',
        lastOkAt: null as unknown as string,
        lastCheckAt: null as unknown as string,
      };
      return reply(route, path, saved);
    }
    if (widgetMatch && method === 'DELETE') {
      saved = null;
      return reply(route, path, undefined, 204);
    }
    if (path === '/api/admin/geocode') {
      return reply(route, path, [
        { name: 'Rotterdam', region: 'South Holland', country: 'Netherlands', lat: 51.9225, lon: 4.47917 },
        { name: 'Rotterdam', region: 'New York', country: 'United States', lat: 42.8, lon: -73.97 },
      ]);
    }
    if (path === '/api/admin/settings' && method === 'PATCH') {
      const patch = req.postDataJSON() as Record<string, unknown>;
      state.settings.push(patch);
      const cur = state.info;
      const next = {
        health: { enabled: (patch.healthEnabled as boolean | undefined) ?? cur.health.enabled },
        clock: {
          enabled: (patch.clockEnabled as boolean | undefined) ?? cur.clock.enabled,
          hour12: 'clockHour12' in patch ? (patch.clockHour12 as boolean | null) : cur.clock.hour12,
        },
        weather: {
          ...INFO_ON.weather,
          enabled: (patch.weatherEnabled as boolean | undefined) ?? cur.weather.enabled,
          place: (patch.weatherPlace as string | undefined) ?? cur.weather.place,
          units: (patch.weatherUnits as 'c' | 'f' | undefined) ?? cur.weather.units,
        },
        search: {
          ...cur.search,
          enabled: (patch.webSearchEnabled as boolean | undefined) ?? cur.search.enabled,
          url: (patch.webSearchUrl as string | undefined) ?? cur.search.url,
        },
      };
      state.info = next as typeof INFO_ON;
      return reply(route, path, {
        showUptimeDisplay: true,
        statusDegradedMs: 1000,
        widgets: {
          healthEnabled: next.health.enabled,
          clockEnabled: next.clock.enabled,
          clockHour12: next.clock.hour12,
          weatherEnabled: next.weather.enabled,
          weatherPlace: next.weather.place,
          weatherUnits: next.weather.units,
          webSearchEnabled: next.search.enabled,
          webSearchUrl: next.search.url,
          kidWebSearch: false,
        },
      });
    }
    if (path === '/api/admin/server-settings') return reply(route, path, settingsBody());
    if (path === '/api/admin/accounts') return reply(route, path, []);
    if (path === '/api/library') return reply(route, path, { library: [] });
    if (path.startsWith('/api/services/') && method === 'PATCH') {
      const id = path.split('/')[3];
      const s = services.find((x) => x.id === id)!;
      return reply(route, path, { ...s, ...(req.postDataJSON() as object), gatus_key: '', clickAction: 'new_tab' });
    }
    return reply(route, path, {});
  });

  return state;
}
