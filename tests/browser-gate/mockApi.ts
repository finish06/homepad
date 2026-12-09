import { type Page } from '@playwright/test';
import { chooseFromGearMenu } from './menus';

// A real-browser fixture for the App Grid stacking gate (SPEC-app-grid §2). We
// deliberately do NOT stand up the Go API + DB in CI — the bug this gate catches
// (z-index hit-testing) lives entirely in the browser's layout/paint/event
// pipeline, so a built app served by `vite preview` with the /api/* layer mocked
// via route interception exercises it faithfully.
const USER = { id: 'u1', email: 'kid@ohana.test', role: 'member', themePref: 'system' };

const SERVICE = {
  id: 'svc-1',
  slug: 'grafana',
  name: 'Grafana',
  description: 'Dashboards',
  url: 'https://grafana.example.test',
  icon: '', // empty → iconSrc falls back to the bundled DEFAULT_ICON (no network)
  status: 'UP',
  favorite: false,
  iconLight: false,
  iconDark: false,
  categoryId: null as string | null, // Uncategorized by default; makeCategorized sets it.
};

// A minimal Category literal for the fixture (camelCase, as api.categories()
// consumes it; gridWidth defaults to 3 via the client backfill when omitted).
// SPEC-box-layout-fill — tilesAcross (0 = Auto, 1–6) is the box's setting; a
// fixture without it is an 18.17.0 API, and the grid maps gridWidth (§5.5).
type FixtureCategory = { id: string; name: string; sortIndex: number; gridWidth?: number; tilesAcross?: number };

// makeBoxes builds the exact A1 layout fixture: one box per spec, at the given
// `width` (--w), each filled with `tools` named verbatim (so a spec can hand a box
// a short 1-line name AND a long 2-line name to compare tile heights). Drives the
// A1 fixed-tile browser gate — tile-width uniformity, two-up wrap, name-height.
export function makeBoxes(
  specs: { width: number; tools: string[] }[],
): { services: (typeof SERVICE)[]; categories: FixtureCategory[] } {
  const categories: FixtureCategory[] = [];
  const services: (typeof SERVICE)[] = [];
  let sid = 0;
  specs.forEach((spec, c) => {
    const cid = `cat-${c + 1}`;
    categories.push({ id: cid, name: `Group ${c + 1}`, sortIndex: c, gridWidth: spec.width });
    for (const name of spec.tools) {
      sid += 1;
      services.push({ ...SERVICE, id: `svc-${sid}`, slug: `svc-${sid}`, name, categoryId: cid });
    }
  });
  return { services, categories };
}

// SPEC-box-layout-fill — a board of named boxes, each with a Tiles across
// setting (0 = Auto) and an app count; `fav` stars that many of the box's
// apps, which the Favorites box copies (first, Auto); `down` marks that many
// of its apps DOWN (the widest status chip, #935). Caleb's board (§3.3) is
// CALEB_BOARD below.
export type BoardBox = { name: string; apps: number; across?: number; fav?: number; down?: number; appNames?: string[] };
export function makeBoard(
  specs: BoardBox[],
  { withAcross = true }: { withAcross?: boolean } = {},
): { services: (typeof SERVICE)[]; categories: FixtureCategory[] } {
  const span = (n: number) => (n === 1 || n === 2 ? 3 : n === 3 ? 4 : n === 4 ? 6 : 12);
  const categories: FixtureCategory[] = [];
  const services: (typeof SERVICE)[] = [];
  let sid = 0;
  specs.forEach((spec, c) => {
    const cid = `cat-${c + 1}`;
    const across = spec.across ?? 0;
    categories.push({
      id: cid,
      name: spec.name,
      sortIndex: c,
      gridWidth: span(across),
      ...(withAcross ? { tilesAcross: across } : {}),
    });
    for (let i = 0; i < spec.apps; i++) {
      sid += 1;
      const name = spec.appNames?.[i] ?? `${spec.name} ${i + 1}`;
      const status = i < (spec.down ?? 0) ? 'DOWN' : 'UP';
      services.push({ ...SERVICE, id: `svc-${sid}`, slug: `svc-${sid}`, name, categoryId: cid, favorite: i < (spec.fav ?? 0), status });
    }
  });
  return { services, categories };
}
// §3.3 — Favorites (3, copied from External's three), External 3 (2 across),
// Media 17 (2), Network 5 (3), Tools 8 (4), Home 2 (Auto).
export const CALEB_BOARD: BoardBox[] = [
  { name: 'External', apps: 3, across: 2, fav: 3 },
  { name: 'Media', apps: 17, across: 2 },
  { name: 'Network', apps: 5, across: 3 },
  { name: 'Tools', apps: 8, across: 4 },
  { name: 'Home', apps: 2, across: 0 },
];

// SPEC-242 fixture: one width-8 box holding one tile per given status, so the
// per-tile status-dot gate can measure the pip's colour/position for every state
// on a single page. Names encode the status ("App UP") for easy locating.
export function makeStatusTiles(
  statuses: string[],
): { services: (typeof SERVICE)[]; categories: FixtureCategory[] } {
  const categories: FixtureCategory[] = [
    { id: 'cat-1', name: 'Status', sortIndex: 0, gridWidth: 8 },
  ];
  const services = statuses.map((status, i) => ({
    ...SERVICE,
    id: `svc-${i + 1}`,
    slug: `svc-${i + 1}`,
    name: `App ${status}`,
    status,
    categoryId: 'cat-1',
  }));
  return { services, categories };
}

// header-zindex.spec fixture: `nCats` categories of `appsPer` apps each. In the
// App Grid, each category renders as a glass box that packs left→right across the
// 6-column page grid, so the rightmost top-row box (its width selector + tool
// links) lands under the right-anchored UserMenu dropdown (the #57 overlap).
export function makeCategorized(
  nCats: number,
  appsPer: number,
): { services: (typeof SERVICE)[]; categories: FixtureCategory[] } {
  const categories: FixtureCategory[] = [];
  const services: (typeof SERVICE)[] = [];
  let sid = 0;
  for (let c = 0; c < nCats; c++) {
    const cid = `cat-${c + 1}`;
    categories.push({ id: cid, name: `Group ${c + 1}`, sortIndex: c });
    for (let i = 0; i < appsPer; i++) {
      sid += 1;
      services.push({
        ...SERVICE,
        id: `svc-${sid}`,
        slug: `svc-${sid}`,
        name: `Service ${sid}`,
        categoryId: cid,
      });
    }
  }
  return { services, categories };
}

export async function mockApi(
  page: Page,
  services: (typeof SERVICE)[] = [SERVICE],
  categories: FixtureCategory[] = [],
  // The App Grid width selector is admin-only; pass 'admin' when a gate needs it
  // in the contested row.
  role: 'member' | 'admin' = 'member',
  // SPEC-tile-density — pin the per-device tile density (localStorage, OQ-9) before
  // the app boots. Defaults to 'large' so the pre-density gates keep asserting the
  // legacy vertical tile after the product default flipped to 'compact'. Pass null
  // to seed nothing (test the fresh-device default).
  density: 'large' | 'compact' | 'list' | null = 'large',
): Promise<void> {
  if (density) {
    await page.addInitScript((d) => localStorage.setItem('homepad:tile-density', d), density);
  }
  // Catch-all registered FIRST so the specific handlers below (LIFO order) take
  // precedence — anything unmocked resolves empty instead of hanging the page.
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, json: {} }));

  await page.route('**/api/me', (route) => route.fulfill({ json: { ...USER, role } }));
  await page.route('**/api/auth/config', (route) => route.fulfill({ json: { oidcEnabled: false, registration: 'invite_only', setupNeeded: false } }));
  await page.route('**/api/services', (route) => route.fulfill({ json: { services } }));
  await page.route('**/api/categories', (route) => route.fulfill({ json: { categories } }));
  await page.route('**/api/me/collapsed-categories', (route) =>
    route.fulfill({ json: { collapsed: [] } }),
  );
  await page.route('**/api/favorites/**', (route) => route.fulfill({ status: 204, body: '' }));
}

// v29 — the favorite ★ is a CONTROL only in arrange mode
// (specs/v29-favorite-star-arrange-only.md). Any gate that drives the star has to
// enter the mode first. Exposed here rather than copied into each spec so the
// gear-menu path lives in one place.
export async function enterArrange(page: Page): Promise<void> {
  await chooseFromGearMenu(page, 'gear-edit-dashboard');
  // The menu closes on activation; wait for the control the caller came for.
  await page.getByTestId('tile-favorite').first().waitFor({ state: 'visible' });
}

// SPEC-tile-status-history (#719) TASK-000b — one app per status, with the
// history the status panel draws. The clock in the specs that use it is frozen
// at HISTORY_NOW (13:40 UTC); checks run every 5 minutes, the newest at 13:39.
// Sonarr is DOWN after 14 passes then 6 failures ("Down for 30 minutes");
// Immich is DEGRADED with slow passes (durationMs over 1 s, slow: true); Radarr
// is UP with only 4 checks; Grafana has no Gatus key; Nextcloud has a key and
// no result yet. Filler tiles put the five in different rows and columns at
// every width, so edge placement has a first and a last column to open on.
export const HISTORY_NOW = Date.parse('2026-12-05T13:40:00Z');

type HistoryCheck = { success: boolean; timestamp: string; durationMs?: number; slow?: true };

function historyChecks(results: { ok: boolean; ms?: number; slow?: boolean }[]): HistoryCheck[] {
  const last = HISTORY_NOW - 58_000; // 13:39:02
  return results.map((r, i) => {
    const c: HistoryCheck = {
      success: r.ok,
      timestamp: new Date(last - (results.length - 1 - i) * 5 * 60_000).toISOString(),
    };
    if (r.ms !== undefined) c.durationMs = r.ms;
    if (r.slow) c.slow = true;
    return c;
  });
}

const IMMICH_MS = [210, 230, 250, 240, 260, 220, 300, 280, 1500, 310, 290, 270, 260, 250, 240, 1200, 1600, 310, 2400, 1930];

export function makeHistoryTiles(): { services: (typeof SERVICE)[]; categories: FixtureCategory[] } {
  const categories: FixtureCategory[] = [{ id: 'cat-1', name: 'Media', sortIndex: 0, gridWidth: 12 }];
  const base = { ...SERVICE, categoryId: 'cat-1', clickAction: 'new_tab', uptimeWindows: {}, uptimeChecks: [] as HistoryCheck[] };
  const sonarr = {
    ...base,
    id: 'svc-sonarr',
    slug: 'sonarr',
    name: 'Sonarr',
    url: 'https://sonarr.example.test',
    status: 'DOWN',
    gatus_key: 'media_sonarr',
    uptimeWindows: { '24h': 0.972, '7d': 0.991, '30d': 0.996 },
    uptimeChecks: historyChecks([
      ...Array.from({ length: 14 }, () => ({ ok: true, ms: 41 })),
      ...Array.from({ length: 6 }, () => ({ ok: false })),
    ]),
  };
  const immich = {
    ...base,
    id: 'svc-immich',
    slug: 'immich',
    name: 'Immich',
    url: 'https://immich.example.test',
    status: 'DEGRADED',
    gatus_key: 'media_immich',
    responseTimeMs: 1930,
    uptimeWindows: { '24h': 0.994, '7d': 0.998, '30d': 0.999 },
    uptimeChecks: historyChecks(IMMICH_MS.map((ms) => ({ ok: true, ms, slow: ms > 1000 }))),
  };
  const radarr = {
    ...base,
    id: 'svc-radarr',
    slug: 'radarr',
    name: 'Radarr',
    url: 'https://radarr.example.test',
    status: 'UP',
    gatus_key: 'media_radarr',
    responseTimeMs: 41,
    uptimeWindows: { '24h': 1, '7d': 0.9995 },
    uptimeChecks: historyChecks([{ ok: true, ms: 39 }, { ok: true, ms: 44 }, { ok: true, ms: 40 }, { ok: true, ms: 41 }]),
  };
  const grafana = { ...base, id: 'svc-grafana', slug: 'grafana', name: 'Grafana', status: 'NOT_MONITORED', gatus_key: '' };
  const nextcloud = {
    ...base,
    id: 'svc-nextcloud',
    slug: 'nextcloud',
    name: 'Nextcloud',
    url: 'https://nextcloud.example.test',
    status: 'UNKNOWN',
    gatus_key: 'cloud_nextcloud',
  };
  const filler = (n: number) => ({
    ...base,
    id: `svc-fill-${n}`,
    slug: `fill-${n}`,
    name: `App ${n}`,
    url: `https://app-${n}.example.test`,
    status: 'UP',
    gatus_key: `fill_${n}`,
    responseTimeMs: 50 + n,
    uptimeWindows: { '24h': 1, '7d': 1, '30d': 0.999 },
    uptimeChecks: historyChecks(Array.from({ length: 20 }, () => ({ ok: true, ms: 50 + n }))),
  });
  const services = [sonarr, filler(1), filler(2), filler(3), filler(4), immich, filler(5), filler(6), radarr, filler(7), filler(8), grafana, filler(9), nextcloud];
  return { services, categories };
}
