import type { Page, Route } from '@playwright/test';

// SPEC-design-system-v2-migration AC-G3 — one fixed household for the before /
// after captures of every round: Kare's demo board (the groups and response
// times of docs/mocks/v2/homepad-migrated/src/data.ts in Code/design-system),
// with the four tile states in Media (one slow, one down, one not monitored).
// Everything that moves (the clock, the build id, the check times) is fixed,
// so two captures of the same commit are the same pixels.

export const FIXED_NOW = new Date('2026-11-28T09:41:00Z');

type State = 'UP' | 'DEGRADED' | 'DOWN' | 'NOT_MONITORED';
type App = { name: string; ms?: number; status?: State; bad?: number[] };

const GROUPS: { name: string; apps: App[] }[] = [
  { name: 'Monitoring', apps: [{ name: 'Beszel', ms: 84 }, { name: 'Dozzle', ms: 15 }, { name: 'Grafana', ms: 32 }, { name: 'Netdata', ms: 177 }, { name: 'Prometheus', ms: 77 }, { name: 'Uptime Kuma', ms: 36 }] },
  { name: 'Dashboards', apps: [{ name: 'Dashy', ms: 165 }, { name: 'Homarr', ms: 40 }, { name: 'Homepage', ms: 77 }] },
  { name: 'Photos', apps: [{ name: 'Ente', ms: 102 }, { name: 'Immich', ms: 97 }, { name: 'PhotoPrism', ms: 96 }] },
  {
    name: 'Media',
    apps: [
      { name: 'Jellyfin', ms: 14 },
      { name: 'Plex', ms: 2380, status: 'DEGRADED' },
      { name: 'Emby', status: 'DOWN', bad: [16, 17, 18, 19] },
      { name: 'Navidrome', status: 'NOT_MONITORED' },
      { name: 'Audiobookshelf', ms: 301 },
    ],
  },
  { name: 'Documents', apps: [{ name: 'BookStack', ms: 444 }, { name: 'Docmost', ms: 587 }, { name: 'Paperless-ngx', ms: 121 }, { name: 'Stirling-PDF', ms: 88 }, { name: 'Outline', ms: 63 }] },
  { name: 'Files', apps: [{ name: 'File Browser', ms: 54 }, { name: 'Nextcloud', ms: 118 }, { name: 'Syncthing', ms: 22 }, { name: 'Seafile', ms: 71 }] },
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

function checks(bad: number[] = []) {
  return Array.from({ length: 20 }, (_, i) => ({
    success: !bad.includes(i),
    timestamp: new Date(FIXED_NOW.getTime() - (19 - i) * 60_000).toISOString(),
  }));
}

export function board() {
  const categories = GROUPS.map((g, i) => ({ id: `c-${slug(g.name)}`, name: g.name, sortIndex: i, gridWidth: 6 }));
  const services = GROUPS.flatMap((g) =>
    g.apps.map((a) => {
      const status = a.status ?? 'UP';
      const monitored = status !== 'NOT_MONITORED';
      return {
        id: slug(a.name),
        slug: slug(a.name),
        name: a.name,
        description: '',
        url: `https://${slug(a.name)}.example.com`,
        icon: '',
        status,
        favorite: false,
        iconLight: false,
        iconDark: false,
        categoryId: `c-${slug(g.name)}`,
        categoryName: g.name,
        gatus_key: monitored ? slug(a.name) : '',
        ...(monitored
          ? {
              uptimeChecks: checks(a.bad),
              uptimeWindows: { '24h': a.bad ? 0.8 : 1, '7d': 0.999, '30d': 0.9995 },
              ...(a.ms ? { responseTimeMs: a.ms } : {}),
            }
          : {}),
      };
    }),
  );
  return { services, categories };
}

export type Who = 'admin' | 'kid' | 'signed-out';

const ACCOUNTS = [
  { id: 'u-alex', name: 'Alex Rivera', role: 'admin', lastSeenAt: null, email: 'alex@example.com', avatarColor: 'blue', hasPassword: true },
  { id: 'u-sam', name: 'Sam Rivera', role: 'admin', lastSeenAt: null, email: 'sam@example.com', avatarColor: 'purple', hasPassword: true },
  { id: 'u-jo', name: 'Jo', role: 'user', lastSeenAt: null, email: 'jo@example.com', avatarColor: '', hasPassword: true },
  { id: 'k-maya', name: 'Maya', role: 'kid', lastSeenAt: null, avatarColor: 'teal', appCount: 5, deviceCount: 1 },
];
const INVITES = [
  { id: 'i-pat', name: 'Pat', role: 'user', createdAt: '2026-11-25T10:00:00Z', expiresAt: '2026-12-02T10:00:00Z', createdBy: { id: 'u-alex', name: 'Alex Rivera' } },
];

const KID_APPS = ['immich', 'photoprism', 'audiobookshelf', 'jellyfin', 'emby'];

export async function mockHousehold(page: Page, who: Who, mode: 'light' | 'dark'): Promise<void> {
  const { services, categories } = board();
  const kid = who === 'kid';
  const user = kid
    ? { id: 'k-maya', email: '', role: 'kid', themePref: mode, name: 'Maya', displayName: 'Maya', avatarColor: 'teal', densityPref: 'large', hiddenWidgets: ['health'], showHealthBar: false, showUptimeDisplay: true }
    : { id: 'u-alex', email: 'alex@example.com', role: 'admin', themePref: mode, name: 'Alex Rivera', displayName: 'Alex Rivera', avatarColor: 'blue', densityPref: 'compact', hiddenWidgets: [], showHealthBar: true, showUptimeDisplay: true, hasPassword: true };
  const visible = kid ? services.filter((s) => KID_APPS.includes(s.id)) : services;
  const visibleCats = kid ? categories.filter((c) => visible.some((s) => s.categoryId === c.id)) : categories;
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (path === '/api/me' && method === 'GET') return who === 'signed-out' ? json(route, { error: 'unauthorized' }, 401) : json(route, user);
    if (path === '/api/auth/config') return json(route, { oidcEnabled: true, registration: 'invite_only', setupNeeded: false });
    if (path === '/api/system/config') return json(route, { showUptimeDisplay: true, statusDegradedMs: 1000 });
    if (path === '/api/services' && method === 'GET') return json(route, { services: visible });
    if (path === '/api/categories' && method === 'GET') return json(route, { categories: visibleCats });
    if (path === '/api/me/collapsed-categories') return json(route, { collapsed: [] });
    if (path === '/api/library') return json(route, { offers: [] });
    if (path === '/api/widgets/info') {
      return json(route, {
        health: { enabled: true },
        clock: { enabled: true, hour12: false },
        weather: { enabled: true, state: 'ok', asOf: FIXED_NOW.toISOString(), place: 'Rotterdam', units: 'c', temp: 7.7, high: 9, low: 2.8, condition: 'cloudy', isDay: true },
        search: { enabled: true, name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}', ...(kid ? {} : { kids: false }) },
      });
    }
    // SPEC-design-system-v2-migration R8 — the household for the Accounts and
    // kid editor frames: Alex (you), another admin, a member, and Maya.
    if (path === '/api/admin/accounts') return json(route, ACCOUNTS);
    if (path === '/api/admin/invites') return json(route, INVITES);
    if (path === '/api/admin/kids/k-maya/services') return json(route, { serviceIds: KID_APPS });
    if (path === '/api/admin/kids/k-maya/sessions') {
      return json(route, [{ id: 's-1', userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', createdAt: '2026-11-20T10:00:00Z', lastSeenAt: FIXED_NOW.toISOString() }]);
    }
    if (path === '/api/alerts' || path === '/api/alerts/history') return json(route, { events: [] });
    if (path === '/api/status') return json(route, { statuses: {} });
    return json(route, {});
  });
}
