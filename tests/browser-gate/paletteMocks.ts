import type { Page, Route } from '@playwright/test';

// SPEC-command-palette-actions — the Ctrl-K gate's own mocked API (plan
// TASK-000; mockApi.ts belongs to other work). Four category groups plus the
// Favorites box, one app per status, a "Darktable" app, enough apps that the
// Network group sits below the fold at 1440×900, and a session per adult role.
// The kid session is kidMocks.ts's, with its 403 recorder.

type Status = 'UP' | 'DOWN' | 'DEGRADED' | 'NOT_MONITORED' | 'UNKNOWN';

export const CATEGORIES = [
  { id: 'cat-media', name: 'Media', sortIndex: 0, gridWidth: 12 },
  { id: 'cat-home', name: 'Home media', sortIndex: 1, gridWidth: 12 },
  { id: 'cat-net', name: 'Network', sortIndex: 2, gridWidth: 12 },
  { id: 'cat-tools', name: 'Tools', sortIndex: 3, gridWidth: 12 },
];

function app(id: string, name: string, categoryId: string, status: Status = 'UP', favorite = false) {
  return {
    id,
    slug: id,
    name,
    description: '',
    url: `https://${id}.example.test`,
    icon: '', // the bundled default icon: no network
    status,
    favorite,
    iconLight: false,
    iconDark: false,
    categoryId,
    categoryName: CATEGORIES.find((c) => c.id === categoryId)!.name,
  };
}

export function paletteServices() {
  const filler = (cat: string, prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => app(`${prefix}-${i + 1}`, `${prefix === 'm' ? 'Movie box' : 'Photo frame'} ${i + 1}`, cat));
  return [
    app('plex', 'Plex', 'cat-media', 'UP', true),
    app('sonarr', 'Sonarr', 'cat-media', 'DOWN'),
    app('jellyfin', 'Jellyfin', 'cat-media'),
    ...filler('cat-media', 'm', 9),
    app('immich', 'Immich', 'cat-home', 'DEGRADED', true),
    app('ha', 'Home Assistant', 'cat-home'),
    ...filler('cat-home', 'p', 9),
    app('pihole', 'Pi-hole', 'cat-net', 'DOWN'),
    app('router', 'Router', 'cat-net', 'NOT_MONITORED'),
    app('unifi', 'UniFi', 'cat-net'),
    app('darktable', 'Darktable', 'cat-tools', 'UNKNOWN'),
    app('grafana', 'Grafana', 'cat-tools'),
  ];
}

export type PaletteMock = {
  // Every request after `startRecording()`, as "METHOD /path".
  requests: string[];
  startRecording: () => void;
  // Every PATCH /api/me body.
  mePatches: Record<string, unknown>[];
};

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

export async function mockPalette(
  page: Page,
  role: 'admin' | 'member',
  opts: { collapsed?: string[]; theme?: 'light' | 'dark' | 'system' } = {},
): Promise<PaletteMock> {
  const user = {
    id: `u-${role}`,
    email: `${role}@example.test`,
    role,
    themePref: opts.theme ?? 'light',
    densityPref: 'compact',
    hiddenWidgets: [] as string[],
    showUptimeDisplay: true,
  };
  const services = paletteServices();
  const mock: PaletteMock = { requests: [], startRecording: () => {}, mePatches: [] };
  let recording = false;
  mock.startRecording = () => {
    recording = true;
  };
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (recording) mock.requests.push(`${method} ${path}`);
    if (path === '/api/me' && method === 'PATCH') {
      const body = req.postDataJSON() as Record<string, unknown>;
      mock.mePatches.push(body);
      Object.assign(user, body);
      return json(route, user);
    }
    if (path === '/api/me') return json(route, user);
    if (path === '/api/auth/config') return json(route, { oidcEnabled: false, registration: 'invite_only', setupNeeded: false });
    if (path === '/api/system/config') return json(route, { showUptimeDisplay: true, statusDegradedMs: 1000 });
    if (path === '/api/services') return json(route, { services });
    if (path === '/api/categories') return json(route, { categories: CATEGORIES });
    if (path === '/api/me/collapsed-categories') return json(route, { collapsed: opts.collapsed ?? [] });
    if (path === '/api/status/refresh') return json(route, { as_of: '2026-12-05T10:00:00Z' });
    if (path === '/api/logout') return route.fulfill({ status: 204, body: '' });
    return json(route, {});
  });
  return mock;
}
