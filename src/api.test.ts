import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addFromLibrary,
  assignCategory,
  authConfig,
  categories,
  createCategory,
  createLibraryApp,
  createService,
  deleteCategory,
  deleteIcon,
  deleteLibraryApp,
  deleteService,
  fetchIcon,
  getCollapsedCategories,
  listLibrary,
  login,
  logout,
  me,
  register,
  renameCategory,
  services,
  setCategoryOrder,
  setCollapsedCategories,
  setFavorite,
  setLayout,
  setLibraryOrder,
  saveTilesAcross,
  systemConfig,
  saveSystemSettings,
  refreshStatus,
  setThemePref,
  updateLibraryApp,
  updateService,
  uploadIcon,
} from './api';

// The client talks ONLY to the same-domain /api proxy — never to Gatus. These
// tests mock global fetch and assert both the URL and the response mapping.
// The URL assertions double as the web half of A11: every call stays under /api.

function mockFetch(body: BodyInit | null, status: number) {
  const fn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response(body, { status }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('authConfig', () => {
  it('reports oidcEnabled:true from /api/auth/config', async () => {
    const fn = mockFetch(JSON.stringify({ oidcEnabled: true }), 200);
    await expect(authConfig()).resolves.toMatchObject({ oidcEnabled: true });
    expect(fn).toHaveBeenCalledWith('/api/auth/config', { credentials: 'include' });
  });

  it('reports oidcEnabled:false when the API says so', async () => {
    mockFetch(JSON.stringify({ oidcEnabled: false }), 200);
    await expect(authConfig()).resolves.toMatchObject({ oidcEnabled: false });
  });

  it('treats a non-200 as oidcEnabled:false', async () => {
    mockFetch(null, 500);
    await expect(authConfig()).resolves.toMatchObject({ oidcEnabled: false });
  });

  it('treats a fetch failure as oidcEnabled:false', async () => {
    const fn = vi.fn(async () => {
      throw new Error('network down');
    });
    vi.stubGlobal('fetch', fn);
    await expect(authConfig()).resolves.toMatchObject({ oidcEnabled: false });
  });
});

describe('me', () => {
  it('returns the user on 200', async () => {
    const fn = mockFetch(JSON.stringify({ id: 'u1', email: 'a@b.c', role: 'member' }), 200);
    await expect(me()).resolves.toEqual({ id: 'u1', email: 'a@b.c', role: 'member' });
    expect(fn).toHaveBeenCalledWith('/api/me', { credentials: 'include' });
  });

  it('returns null when unauthenticated (401)', async () => {
    mockFetch(null, 401);
    await expect(me()).resolves.toBeNull();
  });
});

describe('login', () => {
  it('returns ok + user on 200', async () => {
    const fn = mockFetch(JSON.stringify({ id: 'u1', email: 'a@b.c', role: 'admin' }), 200);
    const r = await login('a@b.c', 'pw');
    expect(r).toEqual({ ok: true, status: 200, user: { id: 'u1', email: 'a@b.c', role: 'admin' } });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/login');
    expect(opts).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ email: 'a@b.c', password: 'pw' });
  });

  it('returns the error body on failure', async () => {
    mockFetch('bad credentials', 401);
    await expect(login('a@b.c', 'pw')).resolves.toEqual({
      ok: false,
      status: 401,
      error: 'bad credentials',
    });
  });

  it('falls back to a generic error when the body is empty', async () => {
    mockFetch(null, 500);
    const r = await login('a@b.c', 'pw');
    expect(r.ok).toBe(false);
    expect(r.error).toBe('request failed (500)');
  });
});

describe('register', () => {
  it('returns ok on 201', async () => {
    mockFetch(null, 201);
    await expect(register('a@b.c', 'pw')).resolves.toEqual({ ok: true, status: 201 });
  });

  it('returns the error body on conflict', async () => {
    mockFetch('email taken', 409);
    await expect(register('a@b.c', 'pw')).resolves.toEqual({
      ok: false,
      status: 409,
      error: 'email taken',
    });
  });
});

describe('logout', () => {
  it('POSTs /api/logout', async () => {
    const fn = mockFetch(null, 204);
    await logout();
    expect(fn).toHaveBeenCalledWith('/api/logout', { method: 'POST', credentials: 'include' });
  });
});

describe('services', () => {
  it('unwraps the services array on 200', async () => {
    const list = [
      { id: 's1', slug: 's1', name: 'Svc', description: 'd', url: 'https://x', icon: 'cog', status: 'UP', favorite: false },
    ];
    const fn = mockFetch(JSON.stringify({ services: list }), 200);
    await expect(services()).resolves.toEqual(list);
    expect(fn).toHaveBeenCalledWith('/api/services', { credentials: 'include' });
  });

  it('returns [] on a non-200', async () => {
    mockFetch(null, 401);
    await expect(services()).resolves.toEqual([]);
  });

  it('returns [] when the payload has no services key', async () => {
    mockFetch(JSON.stringify({}), 200);
    await expect(services()).resolves.toEqual([]);
  });
});

describe('setFavorite', () => {
  it('POSTs to favorite and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(setFavorite('s1', true)).resolves.toBe(true);
    expect(fn).toHaveBeenCalledWith('/api/favorites/s1', { method: 'POST', credentials: 'include' });
  });

  it('DELETEs to unfavorite and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(setFavorite('s1', false)).resolves.toBe(true);
    expect(fn).toHaveBeenCalledWith('/api/favorites/s1', { method: 'DELETE', credentials: 'include' });
  });

  it('returns false on a non-204', async () => {
    mockFetch(null, 500);
    await expect(setFavorite('s1', true)).resolves.toBe(false);
  });
});

describe('createService', () => {
  const input = {
    slug: 'plex',
    name: 'Plex',
    description: 'Media',
    url: 'https://plex.x',
    icon: 'https://plex.x/icon.png',
    gatus_key: 'plex',
  };

  it('POSTs the catalog fields and returns the created service on 201', async () => {
    const created = { id: 's1', ...input, status: 'UNKNOWN', favorite: false, iconLight: false, iconDark: false };
    const fn = mockFetch(JSON.stringify(created), 201);
    const r = await createService(input);
    expect(r).toEqual({ ok: true, status: 201, service: created });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/services');
    expect(opts).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual(input);
  });

  it('surfaces the server error inline on a 409 slug collision', async () => {
    mockFetch('a service with that slug already exists', 409);
    await expect(createService(input)).resolves.toEqual({
      ok: false,
      status: 409,
      error: 'a service with that slug already exists',
    });
  });

  it('surfaces a 403 forbidden for a non-admin', async () => {
    mockFetch('admin role required', 403);
    const r = await createService(input);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
    expect(r.service).toBeUndefined();
  });
});

describe('updateService', () => {
  it('PATCHes only the given fields and returns the updated service on 200', async () => {
    const updated = {
      id: 's1', slug: 'plex', name: 'Plex Media', description: 'Media', url: 'https://plex.x',
      icon: '', status: 'UP', favorite: false, iconLight: false, iconDark: false,
    };
    const fn = mockFetch(JSON.stringify(updated), 200);
    const r = await updateService('s1', { name: 'Plex Media' });
    expect(r).toEqual({ ok: true, status: 200, service: updated });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/services/s1');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ name: 'Plex Media' });
  });

  it('surfaces the server error inline on a 409 slug collision', async () => {
    mockFetch('a service with that slug already exists', 409);
    await expect(updateService('s1', { slug: 'taken' })).resolves.toEqual({
      ok: false,
      status: 409,
      error: 'a service with that slug already exists',
    });
  });

  it('v21 — carries categoryId in the same PATCH so a tile edit is one request', async () => {
    const updated = {
      id: 's1', slug: 'plex', name: 'Plex', description: '', url: 'https://plex.x',
      icon: '', status: 'UP', favorite: false, iconLight: false, iconDark: false,
      categoryId: 'c2', categoryName: 'Tools',
    };
    const fn = mockFetch(JSON.stringify(updated), 200);
    await updateService('s1', { name: 'Plex', categoryId: 'c2' });
    const [, opts] = fn.mock.calls[0];
    expect(JSON.parse(opts!.body as string)).toEqual({ name: 'Plex', categoryId: 'c2' });
  });
});

describe('fetchIcon', () => {
  it('POSTs fetch-icon and returns the stored icon url on 200 (v21 §7.4)', async () => {
    const fn = mockFetch(JSON.stringify({ iconUrl: '/api/services/s1/icon/light' }), 200);
    await expect(fetchIcon('s1')).resolves.toEqual({
      ok: true,
      status: 200,
      iconUrl: '/api/services/s1/icon/light',
    });
    const [url, opts] = fn.mock.calls[0];
    // v22 §6.4 — the variant is carried on the query string; defaults to light.
    expect(url).toBe('/api/services/s1/fetch-icon?variant=light');
    expect(opts).toMatchObject({ method: 'POST', credentials: 'include' });
  });

  it('carries the requested variant on the query string (v22 §6.4)', async () => {
    const fn = mockFetch(JSON.stringify({ iconUrl: '/api/services/s1/icon/dark' }), 200);
    await fetchIcon('s1', 'dark');
    expect(fn.mock.calls[0][0]).toBe('/api/services/s1/fetch-icon?variant=dark');
  });

  it('surfaces the server 422 reason inline when no favicon is found', async () => {
    mockFetch('Could not fetch favicon: no favicon found', 422);
    await expect(fetchIcon('s1')).resolves.toEqual({
      ok: false,
      status: 422,
      error: 'Could not fetch favicon: no favicon found',
    });
  });
});

describe('setLayout', () => {
  it('PUTs /api/layout with the order and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(setLayout(['a', 'b', 'c'])).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/layout');
    expect(opts).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ order: ['a', 'b', 'c'] });
  });

  it('returns false on a non-204 (e.g. 404 unknown id)', async () => {
    mockFetch('no such service in order', 404);
    await expect(setLayout(['nope'])).resolves.toBe(false);
  });
});

describe('uploadIcon', () => {
  it('PUTs raw PNG bytes with image/png and returns ok on 204', async () => {
    const fn = mockFetch(null, 204);
    const png = new Blob([new Uint8Array([0x89, 0x50])], { type: 'image/png' });
    await expect(uploadIcon('s1', 'light', png)).resolves.toEqual({ ok: true, status: 204 });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/services/s1/icon/light');
    expect(opts).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect((opts!.headers as Record<string, string>)['Content-Type']).toBe('image/png');
    expect(opts!.body).toBe(png);
  });

  it('surfaces the server validation error on a non-204 (e.g. 415)', async () => {
    mockFetch('not a png', 415);
    const png = new Blob([new Uint8Array([1])], { type: 'image/png' });
    await expect(uploadIcon('s1', 'dark', png)).resolves.toEqual({
      ok: false,
      status: 415,
      error: 'not a png',
    });
  });
});

describe('deleteIcon', () => {
  it('DELETEs the variant and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(deleteIcon('s1', 'dark')).resolves.toBe(true);
    expect(fn).toHaveBeenCalledWith('/api/services/s1/icon/dark', {
      method: 'DELETE',
      credentials: 'include',
    });
  });

  it('returns false on a non-204 (e.g. 403 non-admin)', async () => {
    mockFetch(null, 403);
    await expect(deleteIcon('s1', 'light')).resolves.toBe(false);
  });
});

describe('deleteService', () => {
  it('DELETEs the service and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(deleteService('s1')).resolves.toBe(true);
    expect(fn).toHaveBeenCalledWith('/api/services/s1', {
      method: 'DELETE',
      credentials: 'include',
    });
  });

  it('returns false on a non-204 (e.g. 403 non-admin)', async () => {
    mockFetch(null, 403);
    await expect(deleteService('s1')).resolves.toBe(false);
  });

  it('SPEC-remove-tile OQ-5 — a 404 (already removed elsewhere) counts as gone, so no ghost rollback', async () => {
    mockFetch(null, 404);
    await expect(deleteService('s1')).resolves.toBe(true);
    mockFetch(null, 500);
    await expect(deleteService('s1')).resolves.toBe(false);
  });
});

// ── v4 categories ──────────────────────────────────────────────────────────

describe('categories (v4)', () => {
  it('unwraps the categories array on 200', async () => {
    const list = [
      { id: 'c1', name: 'Media', sortIndex: 0 },
      { id: 'c2', name: 'Infra', sortIndex: 1 },
    ];
    const fn = mockFetch(JSON.stringify({ categories: list }), 200);
    // categories() backfills the SPEC layout fields (row=sortIndex, col=0,
    // width=100) and the App Grid box span (gridWidth=6, half — SPEC-app-grid §10.4) so a
    // pre-migration server still renders sensibly.
    await expect(categories()).resolves.toEqual([
      { id: 'c1', name: 'Media', sortIndex: 0, gridWidth: 6, layoutRow: 0, layoutColOrder: 0, layoutWidthPct: 100 },
      { id: 'c2', name: 'Infra', sortIndex: 1, gridWidth: 6, layoutRow: 1, layoutColOrder: 0, layoutWidthPct: 100 },
    ]);
    expect(fn).toHaveBeenCalledWith('/api/categories', { credentials: 'include' });
  });

  it('passes through a server-provided gridWidth and tilesAcross (SPEC-box-layout-fill §5.3)', async () => {
    const list = [{ id: 'c1', name: 'Media', sortIndex: 0, gridWidth: 12, tilesAcross: 5 }];
    mockFetch(JSON.stringify({ categories: list }), 200);
    const got = await categories();
    expect(got[0].gridWidth).toBe(12);
    expect(got[0].tilesAcross).toBe(5);
  });

  it('returns [] on a non-200 (falls back to flat render)', async () => {
    mockFetch(null, 401);
    await expect(categories()).resolves.toEqual([]);
  });

  it('returns [] when the payload has no categories key', async () => {
    mockFetch(JSON.stringify({}), 200);
    await expect(categories()).resolves.toEqual([]);
  });
});

describe('createCategory (v4)', () => {
  it('POSTs the name and returns the created category on 201', async () => {
    const created = { id: 'c1', name: 'Media', sortIndex: 0 };
    const fn = mockFetch(JSON.stringify(created), 201);
    const r = await createCategory('Media');
    expect(r).toEqual({ ok: true, status: 201, category: created });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/categories');
    expect(opts).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ name: 'Media' });
  });

  it('surfaces a 409 duplicate-name error inline', async () => {
    mockFetch('a category with that name already exists', 409);
    await expect(createCategory('Media')).resolves.toEqual({
      ok: false,
      status: 409,
      error: 'a category with that name already exists',
    });
  });

  it('surfaces a 403 forbidden for a non-admin', async () => {
    mockFetch('admin role required', 403);
    const r = await createCategory('Media');
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
    expect(r.category).toBeUndefined();
  });
});

describe('renameCategory (v4)', () => {
  it('PATCHes the name and returns the updated category on 200', async () => {
    const updated = { id: 'c1', name: 'Infra', sortIndex: 0 };
    const fn = mockFetch(JSON.stringify(updated), 200);
    const r = await renameCategory('c1', 'Infra');
    expect(r).toEqual({ ok: true, status: 200, category: updated });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/categories/c1');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ name: 'Infra' });
  });

  it('surfaces a 404 unknown id inline', async () => {
    mockFetch('no such category', 404);
    await expect(renameCategory('nope', 'Infra')).resolves.toEqual({
      ok: false,
      status: 404,
      error: 'no such category',
    });
  });

  it('surfaces a 409 duplicate-name inline', async () => {
    mockFetch('a category with that name already exists', 409);
    const r = await renameCategory('c1', 'Media');
    expect(r.ok).toBe(false);
    expect(r.status).toBe(409);
  });
});

describe('saveTilesAcross (SPEC-box-layout-fill §5.5, AC-053)', () => {
  it('PATCHes { tilesAcross, gridWidth } with the matching span and returns true on 200', async () => {
    const fn = mockFetch(JSON.stringify({ id: 'c1', name: 'Media', sortIndex: 0, gridWidth: 4, tilesAcross: 3 }), 200);
    await expect(saveTilesAcross('c1', 3)).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/categories/c1');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ tilesAcross: 3, gridWidth: 4 });
  });

  it('sends Auto as tilesAcross 0 with span 12', async () => {
    const fn = mockFetch('{}', 200);
    await saveTilesAcross('c1', 0);
    expect(JSON.parse(fn.mock.calls[0][1]!.body as string)).toEqual({ tilesAcross: 0, gridWidth: 12 });
  });

  it('returns false on a non-200 (e.g. 403 non-admin / 400 out of range)', async () => {
    mockFetch('tilesAcross must be 0 (Auto) or 1 to 6', 400);
    await expect(saveTilesAcross('c1', 9)).resolves.toBe(false);
  });
});

describe('deleteCategory (v4)', () => {
  it('DELETEs the category and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(deleteCategory('c1')).resolves.toBe(true);
    expect(fn).toHaveBeenCalledWith('/api/categories/c1', {
      method: 'DELETE',
      credentials: 'include',
    });
  });

  it('returns false on a non-204 (e.g. 403 non-admin)', async () => {
    mockFetch(null, 403);
    await expect(deleteCategory('c1')).resolves.toBe(false);
  });
});

describe('setCategoryOrder (v4)', () => {
  it('PUTs /api/categories/order with the order and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(setCategoryOrder(['c2', 'c1'])).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/categories/order');
    expect(opts).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ order: ['c2', 'c1'] });
  });

  it('returns false on a non-204 (e.g. 404 unknown id in order)', async () => {
    mockFetch('no such category in order', 404);
    await expect(setCategoryOrder(['nope'])).resolves.toBe(false);
  });
});

describe('assignCategory (v4)', () => {
  it('PATCHes the service categoryId and returns the updated service on 200', async () => {
    const updated = {
      id: 's1', slug: 'plex', name: 'Plex', description: 'd', url: 'https://plex.x',
      icon: '', status: 'UP', favorite: false, iconLight: false, iconDark: false,
      categoryId: 'c1', categoryName: 'Media',
    };
    const fn = mockFetch(JSON.stringify(updated), 200);
    const r = await assignCategory('s1', 'c1');
    expect(r).toEqual({ ok: true, status: 200, service: updated });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/services/s1');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ categoryId: 'c1' });
  });

  it('sends categoryId:null to clear back to Uncategorized', async () => {
    const fn = mockFetch(
      JSON.stringify({ id: 's1', categoryId: null, categoryName: null }),
      200,
    );
    await assignCategory('s1', null);
    const [, opts] = fn.mock.calls[0];
    expect(JSON.parse(opts!.body as string)).toEqual({ categoryId: null });
  });

  it('surfaces a 400 for a categoryId naming no category', async () => {
    mockFetch('no such category', 400);
    await expect(assignCategory('s1', 'bogus')).resolves.toEqual({
      ok: false,
      status: 400,
      error: 'no such category',
    });
  });
});

describe('setThemePref (v3)', () => {
  it('PATCHes /api/me with the themePref and returns true on 200', async () => {
    const fn = mockFetch(JSON.stringify({ id: 'u1', themePref: 'dark' }), 200);
    await expect(setThemePref('dark')).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/me');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ themePref: 'dark' });
  });

  it('returns false on a non-200 (e.g. 400 invalid value / 401 no session)', async () => {
    mockFetch('invalid themePref', 400);
    await expect(setThemePref('system')).resolves.toBe(false);
    mockFetch(null, 401);
    await expect(setThemePref('light')).resolves.toBe(false);
  });
});

// ── v5 collapsible categories (per-user collapse set) ────────────────────────

// SPEC-group-header-collapse §3.5 — the web client for the v5 routes.
describe('getCollapsedCategories', () => {
  it('GETs /api/me/collapsed-categories and returns the ids on 200', async () => {
    const fn = mockFetch(JSON.stringify({ collapsed: ['c1', 'c2'] }), 200);
    await expect(getCollapsedCategories()).resolves.toEqual(['c1', 'c2']);
    expect(fn).toHaveBeenCalledWith('/api/me/collapsed-categories', { credentials: 'include' });
  });

  it('reads a 200 without a collapsed array as unknown (null), and drops non-string ids', async () => {
    // Unknown, not empty: the grid must not save folds over a set it never saw.
    mockFetch(JSON.stringify({}), 200);
    await expect(getCollapsedCategories()).resolves.toBeNull();
    mockFetch(JSON.stringify({ collapsed: null }), 200);
    await expect(getCollapsedCategories()).resolves.toBeNull();
    mockFetch(JSON.stringify({ collapsed: [] }), 200);
    await expect(getCollapsedCategories()).resolves.toEqual([]);
    mockFetch(JSON.stringify({ collapsed: ['c1', 7, null] }), 200);
    await expect(getCollapsedCategories()).resolves.toEqual(['c1']);
  });

  it('returns null on a non-200, a bad body or a network failure', async () => {
    mockFetch(null, 401);
    await expect(getCollapsedCategories()).resolves.toBeNull();
    mockFetch('<html>', 200);
    await expect(getCollapsedCategories()).resolves.toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(getCollapsedCategories()).resolves.toBeNull();
  });
});

describe('setCollapsedCategories', () => {
  it('PUTs the whole set and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(setCollapsedCategories(['c2', 'c1'])).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/me/collapsed-categories');
    expect(opts).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ collapsed: ['c2', 'c1'] });
  });

  it('sends an empty set as []', async () => {
    const fn = mockFetch(null, 204);
    await setCollapsedCategories([]);
    expect(JSON.parse(fn.mock.calls[0][1]!.body as string)).toEqual({ collapsed: [] });
  });

  it("returns false on anything but 204 (a kid's 403 included) and on a network failure", async () => {
    mockFetch(null, 200);
    await expect(setCollapsedCategories(['c1'])).resolves.toBe(false);
    mockFetch('bad json', 400);
    await expect(setCollapsedCategories(['c1'])).resolves.toBe(false);
    mockFetch(null, 403);
    await expect(setCollapsedCategories(['c1'])).resolves.toBe(false);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(setCollapsedCategories(['c1'])).resolves.toBe(false);
  });
});

describe('setLayout', () => {
  it('PUTs /api/layout with the order and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(setLayout(['a', 'b', 'c'])).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/layout');
    expect(opts).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ order: ['a', 'b', 'c'] });
  });

  it('returns false on a non-204 (e.g. 404 unknown id)', async () => {
    mockFetch('no such service in order', 404);
    await expect(setLayout(['nope'])).resolves.toBe(false);
  });
});

describe('uploadIcon', () => {
  it('PUTs raw PNG bytes with image/png and returns ok on 204', async () => {
    const fn = mockFetch(null, 204);
    const png = new Blob([new Uint8Array([0x89, 0x50])], { type: 'image/png' });
    await expect(uploadIcon('s1', 'light', png)).resolves.toEqual({ ok: true, status: 204 });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/services/s1/icon/light');
    expect(opts).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect((opts!.headers as Record<string, string>)['Content-Type']).toBe('image/png');
    expect(opts!.body).toBe(png);
  });

  it('surfaces the server validation error on a non-204 (e.g. 415)', async () => {
    mockFetch('not a png', 415);
    const png = new Blob([new Uint8Array([1])], { type: 'image/png' });
    await expect(uploadIcon('s1', 'dark', png)).resolves.toEqual({
      ok: false,
      status: 415,
      error: 'not a png',
    });
  });
});

describe('deleteIcon', () => {
  it('DELETEs the variant and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(deleteIcon('s1', 'dark')).resolves.toBe(true);
    expect(fn).toHaveBeenCalledWith('/api/services/s1/icon/dark', {
      method: 'DELETE',
      credentials: 'include',
    });
  });

  it('returns false on a non-204 (e.g. 403 non-admin)', async () => {
    mockFetch(null, 403);
    await expect(deleteIcon('s1', 'light')).resolves.toBe(false);
  });
});

describe('deleteService', () => {
  it('DELETEs the service and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(deleteService('s1')).resolves.toBe(true);
    expect(fn).toHaveBeenCalledWith('/api/services/s1', {
      method: 'DELETE',
      credentials: 'include',
    });
  });

  it('returns false on a non-204 (e.g. 403 non-admin)', async () => {
    mockFetch(null, 403);
    await expect(deleteService('s1')).resolves.toBe(false);
  });

  it('SPEC-remove-tile OQ-5 — a 404 (already removed elsewhere) counts as gone, so no ghost rollback', async () => {
    mockFetch(null, 404);
    await expect(deleteService('s1')).resolves.toBe(true);
    mockFetch(null, 500);
    await expect(deleteService('s1')).resolves.toBe(false);
  });
});

// ── v4 categories ──────────────────────────────────────────────────────────

describe('categories (v4)', () => {
  it('unwraps the categories array on 200', async () => {
    const list = [
      { id: 'c1', name: 'Media', sortIndex: 0 },
      { id: 'c2', name: 'Infra', sortIndex: 1 },
    ];
    const fn = mockFetch(JSON.stringify({ categories: list }), 200);
    // categories() backfills the SPEC layout fields (row=sortIndex, col=0,
    // width=100) and the App Grid box span (gridWidth=6, half — SPEC-app-grid §10.4) so a
    // pre-migration server still renders sensibly.
    await expect(categories()).resolves.toEqual([
      { id: 'c1', name: 'Media', sortIndex: 0, gridWidth: 6, layoutRow: 0, layoutColOrder: 0, layoutWidthPct: 100 },
      { id: 'c2', name: 'Infra', sortIndex: 1, gridWidth: 6, layoutRow: 1, layoutColOrder: 0, layoutWidthPct: 100 },
    ]);
    expect(fn).toHaveBeenCalledWith('/api/categories', { credentials: 'include' });
  });

  it('passes through a server-provided gridWidth and tilesAcross (SPEC-box-layout-fill §5.3)', async () => {
    const list = [{ id: 'c1', name: 'Media', sortIndex: 0, gridWidth: 12, tilesAcross: 5 }];
    mockFetch(JSON.stringify({ categories: list }), 200);
    const got = await categories();
    expect(got[0].gridWidth).toBe(12);
    expect(got[0].tilesAcross).toBe(5);
  });

  it('returns [] on a non-200 (falls back to flat render)', async () => {
    mockFetch(null, 401);
    await expect(categories()).resolves.toEqual([]);
  });

  it('returns [] when the payload has no categories key', async () => {
    mockFetch(JSON.stringify({}), 200);
    await expect(categories()).resolves.toEqual([]);
  });
});

describe('createCategory (v4)', () => {
  it('POSTs the name and returns the created category on 201', async () => {
    const created = { id: 'c1', name: 'Media', sortIndex: 0 };
    const fn = mockFetch(JSON.stringify(created), 201);
    const r = await createCategory('Media');
    expect(r).toEqual({ ok: true, status: 201, category: created });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/categories');
    expect(opts).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ name: 'Media' });
  });

  it('surfaces a 409 duplicate-name error inline', async () => {
    mockFetch('a category with that name already exists', 409);
    await expect(createCategory('Media')).resolves.toEqual({
      ok: false,
      status: 409,
      error: 'a category with that name already exists',
    });
  });

  it('surfaces a 403 forbidden for a non-admin', async () => {
    mockFetch('admin role required', 403);
    const r = await createCategory('Media');
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
    expect(r.category).toBeUndefined();
  });
});

describe('renameCategory (v4)', () => {
  it('PATCHes the name and returns the updated category on 200', async () => {
    const updated = { id: 'c1', name: 'Infra', sortIndex: 0 };
    const fn = mockFetch(JSON.stringify(updated), 200);
    const r = await renameCategory('c1', 'Infra');
    expect(r).toEqual({ ok: true, status: 200, category: updated });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/categories/c1');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ name: 'Infra' });
  });

  it('surfaces a 404 unknown id inline', async () => {
    mockFetch('no such category', 404);
    await expect(renameCategory('nope', 'Infra')).resolves.toEqual({
      ok: false,
      status: 404,
      error: 'no such category',
    });
  });

  it('surfaces a 409 duplicate-name inline', async () => {
    mockFetch('a category with that name already exists', 409);
    const r = await renameCategory('c1', 'Media');
    expect(r.ok).toBe(false);
    expect(r.status).toBe(409);
  });
});

describe('saveTilesAcross (SPEC-box-layout-fill §5.5, AC-053)', () => {
  it('PATCHes { tilesAcross, gridWidth } with the matching span and returns true on 200', async () => {
    const fn = mockFetch(JSON.stringify({ id: 'c1', name: 'Media', sortIndex: 0, gridWidth: 4, tilesAcross: 3 }), 200);
    await expect(saveTilesAcross('c1', 3)).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/categories/c1');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ tilesAcross: 3, gridWidth: 4 });
  });

  it('sends Auto as tilesAcross 0 with span 12', async () => {
    const fn = mockFetch('{}', 200);
    await saveTilesAcross('c1', 0);
    expect(JSON.parse(fn.mock.calls[0][1]!.body as string)).toEqual({ tilesAcross: 0, gridWidth: 12 });
  });

  it('returns false on a non-200 (e.g. 403 non-admin / 400 out of range)', async () => {
    mockFetch('tilesAcross must be 0 (Auto) or 1 to 6', 400);
    await expect(saveTilesAcross('c1', 9)).resolves.toBe(false);
  });
});

describe('deleteCategory (v4)', () => {
  it('DELETEs the category and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(deleteCategory('c1')).resolves.toBe(true);
    expect(fn).toHaveBeenCalledWith('/api/categories/c1', {
      method: 'DELETE',
      credentials: 'include',
    });
  });

  it('returns false on a non-204 (e.g. 403 non-admin)', async () => {
    mockFetch(null, 403);
    await expect(deleteCategory('c1')).resolves.toBe(false);
  });
});

describe('setCategoryOrder (v4)', () => {
  it('PUTs /api/categories/order with the order and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(setCategoryOrder(['c2', 'c1'])).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/categories/order');
    expect(opts).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ order: ['c2', 'c1'] });
  });

  it('returns false on a non-204 (e.g. 404 unknown id in order)', async () => {
    mockFetch('no such category in order', 404);
    await expect(setCategoryOrder(['nope'])).resolves.toBe(false);
  });
});

describe('assignCategory (v4)', () => {
  it('PATCHes the service categoryId and returns the updated service on 200', async () => {
    const updated = {
      id: 's1', slug: 'plex', name: 'Plex', description: 'd', url: 'https://plex.x',
      icon: '', status: 'UP', favorite: false, iconLight: false, iconDark: false,
      categoryId: 'c1', categoryName: 'Media',
    };
    const fn = mockFetch(JSON.stringify(updated), 200);
    const r = await assignCategory('s1', 'c1');
    expect(r).toEqual({ ok: true, status: 200, service: updated });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/services/s1');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ categoryId: 'c1' });
  });

  it('sends categoryId:null to clear back to Uncategorized', async () => {
    const fn = mockFetch(
      JSON.stringify({ id: 's1', categoryId: null, categoryName: null }),
      200,
    );
    await assignCategory('s1', null);
    const [, opts] = fn.mock.calls[0];
    expect(JSON.parse(opts!.body as string)).toEqual({ categoryId: null });
  });

  it('surfaces a 400 for a categoryId naming no category', async () => {
    mockFetch('no such category', 400);
    await expect(assignCategory('s1', 'bogus')).resolves.toEqual({
      ok: false,
      status: 400,
      error: 'no such category',
    });
  });
});

describe('setThemePref (v3)', () => {
  it('PATCHes /api/me with the themePref and returns true on 200', async () => {
    const fn = mockFetch(JSON.stringify({ id: 'u1', themePref: 'dark' }), 200);
    await expect(setThemePref('dark')).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/me');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ themePref: 'dark' });
  });

  it('returns false on a non-200 (e.g. 400 invalid value / 401 no session)', async () => {
    mockFetch('invalid themePref', 400);
    await expect(setThemePref('system')).resolves.toBe(false);
    mockFetch(null, 401);
    await expect(setThemePref('light')).resolves.toBe(false);
  });
});

// v9.3 App Library client (§7.2/§7.3) — browse + add-from-library for any user,
// CRUD for admins. URL + body + status-mapping assertions, same shape as the
// rest of this suite; supports A16 (browse/add) and A17 (library management).
describe('listLibrary (A16/A9)', () => {
  const offer = {
    id: 'L1', name: 'Jellyfin', url: 'https://jf.x', icon: 'https://jf.x/i.png',
    description: 'Media server', suggestedCategory: 'Media', sortIndex: 0, added: false,
  };

  it('GETs /api/library and unwraps the offers array in order', async () => {
    const fn = mockFetch(JSON.stringify({ library: [offer] }), 200);
    await expect(listLibrary()).resolves.toEqual([offer]);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/library');
    expect(opts).toMatchObject({ credentials: 'include' });
  });

  it('returns [] on a non-200 so the browse surface degrades gracefully', async () => {
    mockFetch(null, 401);
    await expect(listLibrary()).resolves.toEqual([]);
  });
});

describe('addFromLibrary (A16/A10)', () => {
  const created = {
    id: 's9', slug: 'jellyfin', name: 'Jellyfin', description: 'Media server',
    url: 'https://jf.x', icon: '', status: 'UNKNOWN', favorite: false,
    iconLight: false, iconDark: false, sourceLibraryId: 'L1',
  };

  it('POSTs /api/library/{id}/add (no body by default) and returns the new service on 201', async () => {
    const fn = mockFetch(JSON.stringify(created), 201);
    const r = await addFromLibrary('L1');
    expect(r).toEqual({ ok: true, status: 201, service: created });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/library/L1/add');
    expect(opts).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(opts!.body).toBeUndefined();
  });

  it('sends {categoryId} when a target category is given', async () => {
    const fn = mockFetch(JSON.stringify(created), 201);
    await addFromLibrary('L1', 'c1');
    const [, opts] = fn.mock.calls[0];
    expect(JSON.parse(opts!.body as string)).toEqual({ categoryId: 'c1' });
  });

  it('surfaces the server error inline on a 400 foreign category', async () => {
    mockFetch('no such category', 400);
    await expect(addFromLibrary('L1', 'foreign')).resolves.toEqual({
      ok: false, status: 400, error: 'no such category',
    });
  });
});

describe('createLibraryApp / updateLibraryApp / deleteLibraryApp / setLibraryOrder (A17/A8)', () => {
  const input = {
    name: 'Jellyfin', url: 'https://jf.x', icon: 'https://jf.x/i.png',
    description: 'Media server', suggestedCategory: 'Media',
  };
  const offer = { id: 'L1', ...input, sortIndex: 0, added: false };

  it('createLibraryApp POSTs /api/library and returns the offer on 201', async () => {
    const fn = mockFetch(JSON.stringify(offer), 201);
    const r = await createLibraryApp(input);
    expect(r).toEqual({ ok: true, status: 201, offer });
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/library');
    expect(opts).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual(input);
  });

  it('createLibraryApp surfaces a 403 for a non-admin', async () => {
    mockFetch('admin role required', 403);
    const r = await createLibraryApp(input);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
    expect(r.offer).toBeUndefined();
  });

  it('updateLibraryApp PATCHes /api/library/{id} with only the given fields on 200', async () => {
    const fn = mockFetch(JSON.stringify({ ...offer, name: 'JF' }), 200);
    const r = await updateLibraryApp('L1', { name: 'JF' });
    expect(r.ok).toBe(true);
    expect(r.offer?.name).toBe('JF');
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/library/L1');
    expect(opts).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ name: 'JF' });
  });

  it('deleteLibraryApp DELETEs /api/library/{id} and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(deleteLibraryApp('L1')).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/library/L1');
    expect(opts).toMatchObject({ method: 'DELETE', credentials: 'include' });
  });

  it('setLibraryOrder PUTs /api/library/order with the id list and returns true on 204', async () => {
    const fn = mockFetch(null, 204);
    await expect(setLibraryOrder(['L2', 'L1'])).resolves.toBe(true);
    const [url, opts] = fn.mock.calls[0];
    expect(url).toBe('/api/library/order');
    expect(opts).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect(JSON.parse(opts!.body as string)).toEqual({ order: ['L2', 'L1'] });
  });
});

// 2026-08-31 request() consolidation — a NETWORK failure (fetch rejects) must
// resolve to the failure shape of each convention, never escape as a rejected
// promise: previously most mutations let the TypeError propagate, so callers'
// optimistic-rollback paths (`if (!ok) revert()`) silently never ran on a
// dropped connection.
describe('network failures resolve to failure values (never reject)', () => {
  function killFetch() {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('network down');
    }));
  }

  it('boolean mutations return false (setFavorite, setLayout)', async () => {
    killFetch();
    await expect(setFavorite('s1', true)).resolves.toBe(false);
    await expect(setLayout(['a', 'b'])).resolves.toBe(false);
  });

  it('Result mutations return ok:false with the status-0 network convention', async () => {
    killFetch();
    await expect(createService({
      slug: 's', name: 'n', description: '', url: 'https://x', icon: '', gatus_key: '',
    })).resolves.toEqual({ ok: false, status: 0, error: 'network error' });
  });

  it('me() resolves null so boot shows the login screen instead of wedging', async () => {
    killFetch();
    await expect(me()).resolves.toBeNull();
  });
});

describe('systemConfig / saveSystemSettings — statusDegradedMs (v16)', () => {
  it('reads the effective Slow threshold and tolerates an older backend without it', async () => {
    mockFetch(JSON.stringify({ showUptimeDisplay: true, statusDegradedMs: 250 }), 200);
    await expect(systemConfig()).resolves.toEqual({ showUptimeDisplay: true, statusDegradedMs: 250 });
    mockFetch(JSON.stringify({ showUptimeDisplay: false }), 200);
    await expect(systemConfig()).resolves.toEqual({ showUptimeDisplay: false, statusDegradedMs: 1000 });
  });

  it('PATCHes statusDegradedMs and returns the persisted config', async () => {
    const fn = mockFetch(JSON.stringify({ showUptimeDisplay: true, statusDegradedMs: 0 }), 200);
    await expect(saveSystemSettings({ statusDegradedMs: 0 })).resolves.toEqual({ showUptimeDisplay: true, statusDegradedMs: 0 });
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe('/api/admin/settings');
    expect(JSON.parse(String(init?.body))).toEqual({ statusDegradedMs: 0 });
  });
});

describe('refreshStatus (SPEC-v24 §12.3, OQ-5)', () => {
  it('POSTs /api/status/refresh and returns ok + the new as_of on 200', async () => {
    const fn = mockFetch(JSON.stringify({ as_of: '2026-09-13T12:00:30Z' }), 200);
    await expect(refreshStatus()).resolves.toEqual({ ok: true, status: 200, asOf: '2026-09-13T12:00:30Z' });
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe('/api/status/refresh');
    expect(init?.method).toBe('POST');
  });

  it('returns ok:false with the standing as_of on 503 (status source unreachable)', async () => {
    mockFetch(JSON.stringify({ error: 'status source unreachable', as_of: '2026-09-13T12:00:00Z' }), 503);
    await expect(refreshStatus()).resolves.toEqual({ ok: false, status: 503, asOf: '2026-09-13T12:00:00Z' });
  });

  it('returns ok:false on a 404 from an older backend without the endpoint', async () => {
    mockFetch('404 page not found', 404);
    await expect(refreshStatus()).resolves.toMatchObject({ ok: false, status: 404 });
  });
});

// #416/#422 — request() used to REPLACE init.headers when opts.headers was given,
// discarding the Content-Type that opts.json had just set. Latent: no caller
// combines them, so the broken path was unreachable from the public API.
//
// That unreachability is the honest limit of this suite. The two tests below pin
// the two paths that DO have callers, so the merge cannot regress them; the
// combined path has no caller and therefore no test, and the comment in api.ts
// carries the precedence rule instead. Writing a test that reaches it would mean
// exporting request() purely to be tested, which trades a real public surface for
// a guard on a path nobody walks.
describe('#416/#422 — request() header handling', () => {
  it('a json caller still sends Content-Type: application/json', async () => {
    const fn = mockFetch(JSON.stringify({ showUptimeDisplay: false, statusDegradedMs: 1000 }), 200);
    await saveSystemSettings({ showUptimeDisplay: false });
    const [, opts] = fn.mock.calls[0];
    expect((opts!.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(opts!.body).toBe(JSON.stringify({ showUptimeDisplay: false }));
  });

  it('a headers caller keeps its OWN Content-Type — overriding is still possible', async () => {
    const fn = mockFetch(null, 204);
    const png = new Blob([new Uint8Array([0x89, 0x50])], { type: 'image/png' });
    await uploadIcon('s1', 'light', png);
    const [, opts] = fn.mock.calls[0];
    // The merge puts opts.headers LAST on purpose, so an explicit override wins.
    expect((opts!.headers as Record<string, string>)['Content-Type']).toBe('image/png');
  });
});
