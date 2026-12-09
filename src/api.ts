// Thin client over the homepad-api endpoints. Same-domain deploy means the
// session cookie is sent automatically; credentials:'include' keeps that
// working through the Vite dev proxy too.

import { spanOf } from './lib/tilesAcross';

// The per-user theme preference (v3). `system` follows the OS; `light`/`dark`
// pin a surface. Stored server-side on the user row, surfaced on every auth
// touchpoint (`me`/`login`/`register`) so the client never needs an extra read.
export type ThemePref = 'system' | 'light' | 'dark';

// v7 §6.2: `name` is the optional display name surfaced by /api/me (empty when
// unset). The avatar derives real initials from it, falling back to the email's
// first letter. Optional so older payloads / fixtures read as "no name".
// densityPref (v16, OQ-9) is optional on the wire so a frontend ahead of its
// backend keeps working: absent → the per-device cache / default applies.
// SPEC-kid-accounts — the three roles. A `kid` is created by an admin, sees only
// its allow-list (filtered server-side), and may change only its theme and its
// favorites; the frontend gates the kid shell on this value (spec §8).
export type Role = 'admin' | 'member' | 'kid';

// SPEC-decisions-18.4.0 §2.4 (#599) — the API said `user` for a member until
// 18.4.0. Every response that carries a role is read through these, so an
// older API during a rolling update still reads as `member`, and the rest of
// the app only ever sees admin, member or kid.
export function withRole<T extends { role: string }>(v: T): T {
  if (!v || typeof v !== 'object' || (v.role as string) !== 'user') return v;
  return { ...v, role: 'member' };
}

export type User = {
  id: string;
  // Empty for a kid: kids have no email (they sign in only via "Sign in this
  // device as …").
  email: string;
  role: Role;
  themePref: ThemePref;
  densityPref?: 'large' | 'compact' | 'list';
  // SPEC-health-widget §4.3 — the widgets and widget parts this person hides:
  // clock, weather, health, healthDetails, tiles. Optional: an 18.7 API sends
  // none, and the app then reads the two old fields below.
  hiddenWidgets?: string[];
  /** @deprecated SPEC-health-widget — read hiddenWidgets; goes away in 19.0.0. */
  showHealthBar?: boolean;
  // cap6 v2 — per-user visibility of the per-tile uptime sparkline. Optional so
  // an older backend that omits the field still type-checks and falls back.
  showUptimeDisplay?: boolean;
  name?: string;
  // SPEC-kid-accounts §7 — the same display name under the spec's name (a kid
  // always has one), and the account's avatar color: one of the accent ids, ""
  // when unset. Both optional so an older backend still type-checks.
  displayName?: string;
  avatarColor?: string;
  /** @deprecated SPEC-health-widget — read hiddenWidgets; goes away in 19.0.0. */
  showWidgets?: boolean;
  // SPEC-password-reset-link AC-020 — an adult who signs in with a password.
  // False for kids and SSO-only accounts; absent (an older API) reads as false.
  hasPassword?: boolean;
};

export type ServiceStatus = 'UP' | 'DOWN' | 'DEGRADED' | 'UNKNOWN' | 'NOT_MONITORED';

export type IconVariant = 'light' | 'dark';

// One historical Gatus check backing the tile's strip and the status panel.
// `success` and `slow` pick the cell; `timestamp` is the hover and the list's
// time. SPEC-tile-status-history §5.2 (AC-037) — `durationMs` is the check's
// response time in whole ms, absent when Gatus gave none (never 0); `slow` is
// present (true) only when the check passed over the Slow threshold. Both are
// optional, so an older server and hand-built fixtures still read.
export type UptimeCheck = { success: boolean; timestamp: string; durationMs?: number; slow?: true };

export type Service = {
  id: string;
  slug: string;
  name: string;
  description: string;
  url: string;
  icon: string;
  status: ServiceStatus;
  favorite: boolean;
  // Whether an admin-uploaded PNG exists for each variant (bytes are never in
  // the list response — only these flags). Default false for older payloads.
  iconLight: boolean;
  iconDark: boolean;
  // v4: the tile's category (null/absent → Uncategorized). Denormalized
  // `categoryName` rides along so the client can render section headers without
  // a second lookup. Optional so older payloads (and test fixtures) read as
  // Uncategorized without churn.
  categoryId?: string | null;
  categoryName?: string | null;
  // The recent Gatus check history (≤20, oldest-first) backing the tile uptime
  // sparkline. Optional/absent → no monitoring; the tile shows no sparkline.
  uptimeChecks?: UptimeCheck[];
  // Gatus's own computed availability per long window ("24h"/"7d"/"30d"),
  // fraction 0..1. Optional/absent/empty → no monitoring or no data; the tile
  // shows no long-window uptime line. Additive.
  uptimeWindows?: Record<string, number>;
  // v23: how a tile's click is routed — 'new_tab' (open in a new browser tab —
  // the hardcoded prior behavior), 'same_tab' (navigate this tab), or 'iframe'
  // (open the in-app IframeOverlay). Optional so a pre-migration server that
  // omits it (and hand-built fixtures) read as new_tab — ToolLink/TileEditModal
  // treat absent/undefined as 'new_tab' (AC-014).
  clickAction?: ClickAction;
  // SPEC-iframe-sandbox-optin — "Let this app keep its sign-in". The overlay
  // keeps the app's own origin only when this is on and the app is on another
  // origin (sandboxFor). Optional: an older server omits it, which reads as
  // off.
  iframeSameOrigin?: boolean;
  // v25: the Gatus endpoint slug backing the tile's health meter (SPEC-v25). The
  // server now returns it on every service ("" when unmonitored) so TileEditModal
  // can prefill the current key. Optional so pre-v25 payloads and hand-built
  // fixtures read as unmonitored — consumers normalize with `?? ''`.
  gatus_key?: string;
  // SPEC-tile-density (OQ-6) — the most-recent Gatus check's response time in ms,
  // shown on the compact/list tile status line ("Online · 41 ms") and in the
  // status panel. GET /api/services sends it whenever the latest check carried
  // a duration, and leaves it out (never 0) otherwise; the line then shows the
  // state word alone.
  responseTimeMs?: number;
  // SPEC-status-widgets §7.2 — the tile's widget values, fetched by the server.
  // Absent when the service has no enabled widget, and always for a kid.
  widget?: TileWidget;
  // v9 provenance: the App Library offer this app was copied from (null for a
  // custom or imported app, or once the offer is deleted). SPEC-remove-tile
  // §4.5 reads it for the Library's duplicate guard. Optional for fixtures.
  sourceLibraryId?: string | null;
};

// SPEC-status-widgets §7.2 — typed numbers only; the browser formats them.
export type WidgetUnit = 'count' | 'percent' | 'bytes_per_sec' | 'ratio';
export type WidgetField = { key: string; label: string; unit: WidgetUnit; value: number; total?: number };
export type WidgetState = 'loading' | 'ok' | 'stale' | 'error';
export type TileWidget = { kind: string; state: WidgetState; asOf: string | null; fields: WidgetField[] };

// v23 — the per-tile click-action enum. Shared across api types, ToolLink, and
// the TileEditModal selector so the three values stay in lockstep.
export type ClickAction = 'new_tab' | 'same_tab' | 'iframe';

// A v4 category: admin-managed shared-catalog metadata. `sortIndex` is the
// admin-controlled order (not alphabetical). The layout fields (SPEC category
// pane width) place the category in a 2D grid: `layoutRow` groups side-by-side
// panes, `layoutColOrder` orders within a row, `layoutWidthPct` (10–100) is the
// pane's share of screen width. Defaults (row=sortIndex, col=0, width=100)
// reproduce the pre-feature stacked full-width layout.
export type Category = {
  id: string;
  name: string;
  sortIndex: number;
  // SPEC-box-layout-fill §5 — the box's width setting, the most tiles in one
  // row: 0 (Auto) or 1–6. An 18.17.0 API doesn't send it; the grid then maps
  // gridWidth (acrossOf, appGridLayout.ts).
  tilesAcross?: number;
  // The older 12-column span (SPEC-app-grid §10.4): 3, 4, 6 or 12, kept in
  // step by the API until 19.0.0. `categories()` backfills 6 (half).
  gridWidth?: number;
  // Optional on the type: a pre-migration server omits them and hand-built
  // Category literals (tests, fixtures) needn't set them. `categories()` always
  // backfills the defaults below, so objects that flow from the API have them;
  // layout consumers normalize with the same defaults for any that don't.
  layoutRow?: number;
  layoutColOrder?: number;
  layoutWidthPct?: number;
};

// A single category's layout assignment, the wire shape for the atomic bulk save.
export type CategoryLayout = {
  id: string;
  layoutRow: number;
  layoutColOrder: number;
  layoutWidthPct: number;
};

// retryAfter is the server's Retry-After in seconds, on a refusal that sent a
// usable one (a 429 from the sign-in limits, SPEC-signin-hardening §8).
export type Result = { ok: boolean; status: number; error?: string; retryAfter?: number };

// The admin-editable catalog fields for create/update (A6), keyed by their
// snake_case wire names. As of v25 the server DOES return `gatus_key` on the read
// model (`Service.gatus_key`), so TileEditModal prefills it; the write shape below
// still carries it for create/PATCH. See ServiceForm for how a blank key is
// omitted from its PATCH.
export type ServiceInput = {
  slug: string;
  name: string;
  description: string;
  url: string;
  icon: string;
  gatus_key: string;
  // v23: the tile's click behavior. Optional on input — omitting it lets the
  // server apply its `new_tab` default (create) or leave the value unchanged
  // (PATCH). Wire name is camelCase `clickAction`, matching the read model.
  clickAction?: ClickAction;
  // SPEC-iframe-sandbox-optin AC-009 — optional: off on create, unchanged on
  // PATCH when omitted. Admin-only, like the rest of this shape.
  iframeSameOrigin?: boolean;
};

// SPEC-household-basics AC-004 — the registration mode and whether the install
// still needs its first (admin) account. `open` is the only mode that offers
// "Create account"; anything else, including an older API that omits the
// field, reads as closed.
export type RegistrationMode = 'open' | 'invite_only';
export type AuthConfig = { oidcEnabled: boolean; registration: RegistrationMode; setupNeeded: boolean };

// cap6 — the global System settings the client reads (GET /api/system/config) and
// an admin writes (PATCH /api/admin/settings). Today it carries the single
// app-grid uptime-display toggle; new settings add fields here.
// statusDegradedMs — the "Slow" threshold: a check that succeeded but took longer
// than this reads DEGRADED. Admin-set in the System panel; the server reports the
// EFFECTIVE value (stored, else its env/default), so the field is always present.
export type SystemConfig = { showUptimeDisplay: boolean; statusDegradedMs: number };
export const DEFAULT_STATUS_DEGRADED_MS = 1000;

// v9.2/v9.3: a library offer — admin-curated catalog metadata any user can browse
// (`GET /api/library`) and copy onto their own dashboard. `added` is the per-user
// hint (do I already hold a copy — D6, non-blocking). `suggestedCategory` is a
// free-text hint, not a category id (D5).
export type LibraryOffer = {
  id: string;
  name: string;
  url: string;
  icon: string;
  description: string;
  suggestedCategory: string;
  sortIndex: number;
  added: boolean;
};

// The admin-editable library fields for create/update (A8). No `sortIndex` —
// order is managed via setLibraryOrder, and a create appends at the end.
export type LibraryAppInput = {
  name: string;
  url: string;
  icon: string;
  description: string;
  suggestedCategory: string;
};

export const jsonHeaders = { 'Content-Type': 'application/json' };

async function errorText(res: Response): Promise<string> {
  const text = (await res.text()).trim();
  return text || `request failed (${res.status})`;
}

// ---------------------------------------------------------------------------
// request() — the one fetch wrapper every endpoint goes through (2026-08-31
// consolidation; docs/reviews/2026-08-30-maintainability-review.md P2.4).
// Always sends credentials:'include'; `json` adds the JSON headers + body. A
// NETWORK failure resolves { status: 0, res: null } instead of rejecting —
// previously most mutations let the TypeError escape, so a dropped connection
// mid-toggle rejected instead of returning false and every caller's optimistic
// rollback path silently never ran. status 0 is the same "network/throw"
// convention servicesWithStatus already documented.
// ---------------------------------------------------------------------------
export type RequestOpts = {
  method?: string;
  json?: unknown;
  headers?: Record<string, string>;
  body?: BodyInit;
};

export async function request(
  path: string,
  opts: RequestOpts = {},
): Promise<{ status: number; res: Response | null }> {
  const init: RequestInit = { credentials: 'include' };
  if (opts.method) init.method = opts.method;
  if (opts.json !== undefined) {
    init.headers = jsonHeaders;
    init.body = JSON.stringify(opts.json);
  }
  // #416/#422 — MERGE rather than replace. This used to be a bare assignment, so
  // `{ json, headers }` together sent a JSON body with no Content-Type: the
  // headers assignment discarded jsonHeaders entirely. No caller combines them
  // today, which is why it was latent — but the type permits it, so the next one
  // would have hit a silent serialization mismatch.
  //
  // Spread order is deliberate: opts.headers comes second, so a caller CAN still
  // override Content-Type on purpose (uploadIcon sends image/png). Augmenting is
  // the default; overriding stays available.
  if (opts.headers) init.headers = { ...(init.headers as Record<string, string> | undefined), ...opts.headers };
  if (opts.body !== undefined) init.body = opts.body;
  try {
    const res = await fetch(path, init);
    return { status: res.status, res };
  } catch {
    return { status: 0, res: null };
  }
}

// boolRequest — the boolean-mutation convention: true only on the expected
// success status, false on anything else INCLUDING a network failure, so the
// caller's optimistic rollback always runs.
async function boolRequest(path: string, success: number, opts: RequestOpts = {}): Promise<boolean> {
  return (await request(path, opts)).status === success;
}

// resultRequest — the Result convention: { ok, status, error? } plus the parsed
// success body handed to `withData` so each endpoint attaches its named entity
// ({ user }, { service }, ...). Network failure → { ok:false, status:0 }.
async function resultRequest<T extends object = Record<never, never>>(
  path: string,
  success: number,
  opts: RequestOpts = {},
  withData?: (data: unknown) => T,
): Promise<Result & Partial<T>> {
  const { status, res } = await request(path, opts);
  if (res && status === success) {
    const extra = withData ? withData(await res.json()) : ({} as T);
    return { ok: true, status, ...extra };
  }
  const failure: Result = {
    ok: false,
    status,
    error: res ? await errorText(res) : 'network error',
    retryAfter: Number(res?.headers.get('Retry-After')) || undefined,
  };
  // A failure carries none of T's optional entity keys — Partial<T> is satisfied
  // vacuously, but tsc can't prove that for an arbitrary T, hence the cast.
  return failure as Result & Partial<T>;
}

// authConfig reports which login methods the API offers, the registration mode
// and whether setup is still needed. Any failure (non-200, network, a non-JSON
// body) assumes sign-up closed and no setup, so a broken config read never shows
// "Create account" (SPEC-household-basics §8), and the PocketID button stays
// hidden.
const CLOSED_CONFIG: AuthConfig = { oidcEnabled: false, registration: 'invite_only', setupNeeded: false };
export async function authConfig(): Promise<AuthConfig> {
  const { status, res } = await request('/api/auth/config');
  if (!res || status !== 200) return CLOSED_CONFIG;
  try {
    const data = (await res.json()) as { oidcEnabled?: unknown; registration?: unknown; setupNeeded?: unknown };
    return {
      oidcEnabled: data.oidcEnabled === true,
      registration: data.registration === 'open' ? 'open' : 'invite_only',
      setupNeeded: data.setupNeeded === true,
    };
  } catch {
    return CLOSED_CONFIG;
  }
}

// systemConfig reads the global System settings (cap6). Like authConfig, any
// non-200 or failed request falls back to the safe default (ON) — the grid must
// never hide uptime just because this fetch hiccuped (AC-008 default-ON). The
// endpoint is public, so this is safe to call before login.
export async function systemConfig(): Promise<SystemConfig> {
  const { status, res } = await request('/api/system/config');
  if (!res || status !== 200) return { showUptimeDisplay: true, statusDegradedMs: DEFAULT_STATUS_DEGRADED_MS };
  try {
    const data = (await res.json()) as { showUptimeDisplay?: boolean; statusDegradedMs?: number };
    return parseSystemConfig(data);
  } catch {
    return { showUptimeDisplay: true, statusDegradedMs: DEFAULT_STATUS_DEGRADED_MS };
  }
}

// saveSystemSettings PATCHes the admin System settings and returns the persisted
// config. Unlike the reads, a non-200 (or network failure) THROWS so the caller
// (the settings toggle) can revert its optimistic state and surface the error
// (§9.2 error path).
export async function saveSystemSettings(patch: Partial<SystemConfig>): Promise<SystemConfig> {
  const { status, res } = await request('/api/admin/settings', { method: 'PATCH', json: patch });
  if (!res) throw new Error('network error');
  if (status !== 200) throw new Error(await errorText(res));
  const data = (await res.json()) as { showUptimeDisplay?: boolean; statusDegradedMs?: number };
  return parseSystemConfig(data);
}

// parseSystemConfig — tolerant of an older backend that omits statusDegradedMs.
function parseSystemConfig(data: { showUptimeDisplay?: boolean; statusDegradedMs?: number }): SystemConfig {
  const ms = data.statusDegradedMs;
  return {
    showUptimeDisplay: data.showUptimeDisplay !== false,
    statusDegradedMs: typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? ms : DEFAULT_STATUS_DEGRADED_MS,
  };
}

// me answers "who is signed in?". null on 401/any failure — a network blip at
// boot shows the login screen rather than wedging the app on a rejected promise.
export async function me(): Promise<User | null> {
  const { status, res } = await request('/api/me');
  return res && status === 200 ? withRole((await res.json()) as User) : null;
}

export async function login(email: string, password: string): Promise<Result & { user?: User }> {
  return resultRequest('/api/login', 200, { method: 'POST', json: { email, password } }, (d) => ({
    user: withRole(d as User),
  }));
}

export async function register(email: string, password: string): Promise<Result> {
  return resultRequest('/api/register', 201, { method: 'POST', json: { email, password } });
}

export async function logout(): Promise<void> {
  await request('/api/logout', { method: 'POST' });
}

// servicesWithStatus is the richer form used by the v13 auto-refresh poll: it
// surfaces the HTTP status alongside the list so the poller can tell a transient
// failure (keep the old data — AC-008) from a 401 session expiry (stop polling —
// AC-011). `status: 0` signals a network/throw. A non-200 yields an empty list,
// which the poller never applies — it only merges on a 200.
export async function servicesWithStatus(): Promise<{ status: number; services: Service[] }> {
  const { status, res } = await request('/api/services');
  if (!res || status !== 200) return { status, services: [] };
  try {
    const data = (await res.json()) as { services: Service[] };
    return { status: 200, services: data.services ?? [] };
  } catch {
    return { status: 0, services: [] };
  }
}

export async function services(): Promise<Service[]> {
  return (await servicesWithStatus()).services;
}

// setFavorite marks (on) or unmarks (off) a service for the current user.
// Returns true on success so the caller can roll back an optimistic update.
export async function setFavorite(id: string, on: boolean): Promise<boolean> {
  return boolRequest(`/api/favorites/${id}`, 204, { method: on ? 'POST' : 'DELETE' });
}

// uploadIcon PUTs a raw PNG for a service's light/dark variant (admin-only;
// the server 403s a non-admin). The bytes ARE the body — no multipart, no
// base64. Same idempotent upsert covers first upload and replace. Returns the
// Result so the caller can surface the server's validation error inline.
export async function uploadIcon(id: string, variant: IconVariant, png: Blob): Promise<Result> {
  return resultRequest(`/api/services/${id}/icon/${variant}`, 204, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/png' },
    body: png,
  });
}

// deleteIcon removes a service's uploaded variant (admin-only; idempotent 204).
// The tile then falls back per the precedence chain. Returns true on success.
export async function deleteIcon(id: string, variant: IconVariant): Promise<boolean> {
  return boolRequest(`/api/services/${id}/icon/${variant}`, 204, { method: 'DELETE' });
}

// deleteService removes an app from the household catalog, so from every
// dashboard (SPEC-remove-tile §4.1). Admin-only: the catalog has no owner since
// SPEC-household-catalog-owner, so any admin may remove any app; a member or a
// kid gets 403, an unknown id 404. Favorites, layout, icons, the widget and kid
// allow-lists cascade server-side. Returns true when the app is gone from the
// server: removed now (204) or already removed by another admin (404), so the
// caller doesn't roll back a ghost tile. Anything else is false, so the caller
// can roll back an optimistic removal.
export async function deleteService(id: string): Promise<boolean> {
  const { status } = await request(`/api/services/${id}`, { method: 'DELETE' });
  return status === 204 || status === 404;
}

// createService adds a new entry to the shared catalog (admin-only; the server
// 403s a non-admin, 409s a slug collision, 400s missing required fields). On
// success it returns the created service so the caller can append it without a
// refetch; on failure it surfaces the server's message inline, like uploadIcon.
export async function createService(input: ServiceInput): Promise<Result & { service?: Service }> {
  return resultRequest('/api/services', 201, { method: 'POST', json: input }, (d) => ({
    service: d as Service,
  }));
}

// updateService patches an existing catalog entry (admin-only; same 403/409 as
// create, plus 404 for an unknown id). Only the fields present in `patch` are
// changed server-side. Returns the updated service on success so the caller can
// reflect the change inline.
export async function updateService(
  id: string,
  // v21: categoryId rides in the SAME PATCH so a tile edit (text fields + a
  // category move) is one request (§6.3). `null` clears to Uncategorized; the
  // backend's optionalString leaves it unchanged when the key is absent.
  patch: Partial<ServiceInput> & { categoryId?: string | null },
): Promise<Result & { service?: Service }> {
  return resultRequest(`/api/services/${id}`, 200, { method: 'PATCH', json: patch }, (d) => ({
    service: d as Service,
  }));
}

// fetchIcon asks the backend to download the favicon from a service's own
// registered url and store it under the given icon variant (v21 §7.4 + v22 §6.4;
// admin-only — 403 non-admin, 404 unknown id, 422 when no usable favicon is
// found). The `variant` query param is v22's per-tab addition; the server
// defaults to 'light' when it is omitted or unrecognised, so this stays
// backward-compatible with a pre-v22 backend. On 200 it returns the stored icon
// url so the caller can bust the preview cache; on any failure it surfaces the
// server's reason inline, like uploadIcon.
export async function fetchIcon(
  id: string,
  variant: IconVariant = 'light',
): Promise<Result & { iconUrl?: string }> {
  return resultRequest(`/api/services/${id}/fetch-icon?variant=${variant}`, 200, { method: 'POST' }, (d) => ({
    iconUrl: (d as { iconUrl?: string }).iconUrl,
  }));
}

// categories lists the shared catalog's categories in admin sort_index order
// (v4). Session-gated server-side; a non-200 (or network failure) yields [] so
// the grid falls back to the flat render rather than erroring.
export async function categories(): Promise<Category[]> {
  const { status, res } = await request('/api/categories');
  if (!res || status !== 200) return [];
  const data = (await res.json()) as { categories: Partial<Category>[] };
  // Default the layout fields so a pre-migration server (no layout columns)
  // renders identically to before: each category on its own row (row=sortIndex),
  // first column, full width (AC9).
  return (data.categories ?? []).map((c) => ({
    id: c.id!,
    name: c.name!,
    sortIndex: c.sortIndex!,
    gridWidth: c.gridWidth ?? 6, // §10.4 — half span is the default (was tile count 3)
    ...(c.tilesAcross !== undefined ? { tilesAcross: c.tilesAcross } : {}),
    layoutRow: c.layoutRow ?? c.sortIndex!,
    layoutColOrder: c.layoutColOrder ?? 0,
    layoutWidthPct: c.layoutWidthPct ?? 100,
  }));
}

// saveTilesAcross persists one box's Tiles across setting (0 = Auto, 1–6)
// through the category PATCH (SPEC-box-layout-fill §5.5). It also sends the
// matching span, so an 18.17.0 API in a split deploy (which ignores the
// unknown field) still saves a width (AC-053). Admin only, server-side.
// Returns true on 200 so the caller can roll back an optimistic change.
export async function saveTilesAcross(id: string, tilesAcross: number): Promise<boolean> {
  return boolRequest(`/api/categories/${id}`, 200, {
    method: 'PATCH',
    json: { tilesAcross, gridWidth: spanOf(tilesAcross) },
  });
}

// saveCategoryLayout persists a batch of category layout assignments via the
// atomic bulk endpoint (all-or-nothing server-side — AC10). Returns true on 200
// so the caller can roll back an optimistic drag/resize on failure.
export async function saveCategoryLayout(layout: CategoryLayout[]): Promise<boolean> {
  return boolRequest('/api/categories/layout', 200, { method: 'PUT', json: { layout } });
}

// createCategory adds a category to the shared catalog (v4; admin-only — the
// server 403s a non-admin, 409s a duplicate name, 400s an empty name). On
// success it returns the created category (appended last) so the caller can add
// it without a refetch; on failure it surfaces the server message inline.
export async function createCategory(
  name: string,
): Promise<Result & { category?: Category }> {
  return resultRequest('/api/categories', 201, { method: 'POST', json: { name } }, (d) => ({
    category: d as Category,
  }));
}

// renameCategory changes a category's name (v4; admin-only — 403 non-admin, 409
// duplicate name, 404 unknown id). Returns the updated category on 200 so the
// caller can reflect it inline.
export async function renameCategory(
  id: string,
  name: string,
): Promise<Result & { category?: Category }> {
  return resultRequest(`/api/categories/${id}`, 200, { method: 'PATCH', json: { name } }, (d) => ({
    category: d as Category,
  }));
}

// deleteCategory removes a category (v4; admin-only; idempotent 204). The FK is
// ON DELETE SET NULL, so its apps fall back to Uncategorized — none are deleted.
// Returns true on success so the caller can roll back an optimistic removal.
export async function deleteCategory(id: string): Promise<boolean> {
  return boolRequest(`/api/categories/${id}`, 204, { method: 'DELETE' });
}

// setCategoryOrder persists the admin category order (v4) — the same whole-array
// contract as setLayout. `order` is the list of category ids, position 0 first;
// the server rewrites each `sort_index`. Returns true on 204 so the caller can
// roll back an optimistic reorder.
export async function setCategoryOrder(order: string[]): Promise<boolean> {
  return boolRequest('/api/categories/order', 204, { method: 'PUT', json: { order } });
}

// assignCategory sets (or clears) a service's category via the v4-extended
// PATCH /api/services/{id} (admin-only). `categoryId` is the target category, or
// `null` to clear to Uncategorized — always sent, so the change is explicit (a
// bogus id → 400). Returns the updated service on 200 so the caller can reflect
// the new categoryId/categoryName inline.
export async function assignCategory(
  serviceId: string,
  categoryId: string | null,
): Promise<Result & { service?: Service }> {
  return resultRequest(`/api/services/${serviceId}`, 200, { method: 'PATCH', json: { categoryId } }, (d) => ({
    service: d as Service,
  }));
}

// setLayout persists the current user's personal tile order (A5). `order` is the
// list of service ids, position 0 first. Returns true on success so the caller
// can roll back an optimistic reorder.
export async function setLayout(order: string[]): Promise<boolean> {
  return boolRequest('/api/layout', 204, { method: 'PUT', json: { order } });
}

// v5 collapsible categories — the signed-in adult's set of folded App Grid
// boxes (SPEC-group-header-collapse §3.5, §4). getCollapsedCategories returns
// the category ids, or null on any failure (network, non-200, a body that does
// not parse) so the grid renders every box open. A 200 without a `collapsed`
// array is null too, not an empty set: the API always sends the array, and the
// grid saves folds only after a real load, so an unknown set must never read as
// empty and be overwritten. Kids never call it (AppGrid gates on isKid).
export async function getCollapsedCategories(): Promise<string[] | null> {
  const { status, res } = await request('/api/me/collapsed-categories');
  if (!res || status !== 200) return null;
  try {
    const data = (await res.json()) as { collapsed?: unknown } | null;
    const ids = data?.collapsed;
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : null;
  } catch {
    return null;
  }
}

// setCollapsedCategories replaces the whole set (PUT, 204, no body). False on
// a network failure or any other status (a kid's 403 included), so the caller
// can put the screen back to the last accepted set.
export async function setCollapsedCategories(ids: string[]): Promise<boolean> {
  return boolRequest('/api/me/collapsed-categories', 204, { method: 'PUT', json: { collapsed: ids } });
}

// listLibrary browses the App Library — every offer in sort_index order, each
// tagged with the caller's `added` hint (A9). Any authenticated user; a non-200
// (or network failure) yields [] so the browse surface shows the empty state
// rather than erroring.
export async function listLibrary(): Promise<LibraryOffer[]> {
  const { status, res } = await request('/api/library');
  if (!res || status !== 200) return [];
  const data = (await res.json()) as { library?: LibraryOffer[] };
  return data.library ?? [];
}

// addFromLibrary copies an offer onto the CALLER's own dashboard (A10) and returns
// the new service so the caller can append it without a refetch. An optional
// `categoryId` files the copy (must be the caller's own — a foreign/bogus id 400s,
// A11); omitted → no body, lands Uncategorized (D4). 404 on an unknown offer.
export async function addFromLibrary(
  id: string,
  categoryId?: string,
): Promise<Result & { service?: Service }> {
  return resultRequest(
    `/api/library/${id}/add`,
    201,
    { method: 'POST', ...(categoryId !== undefined ? { json: { categoryId } } : {}) },
    (d) => ({ service: d as Service }),
  );
}

// createLibraryApp adds a new offer to the App Library (admin only — 403 non-admin,
// 400 missing name/url). Appends at the end of the browse order. Returns the
// created offer on 201 so the manager can reflect it without a refetch.
export async function createLibraryApp(
  input: LibraryAppInput,
): Promise<Result & { offer?: LibraryOffer }> {
  return resultRequest('/api/library', 201, { method: 'POST', json: input }, (d) => ({
    offer: d as LibraryOffer,
  }));
}

// updateLibraryApp edits an offer (admin only — 403 non-admin, 404 unknown id).
// Only the fields present in `patch` change; editing does NOT propagate to copies
// users already hold (C1). Returns the updated offer on 200.
export async function updateLibraryApp(
  id: string,
  patch: Partial<LibraryAppInput>,
): Promise<Result & { offer?: LibraryOffer }> {
  return resultRequest(`/api/library/${id}`, 200, { method: 'PATCH', json: patch }, (d) => ({
    offer: d as LibraryOffer,
  }));
}

// deleteLibraryApp removes an offer (admin only; idempotent 204). Existing copies
// are untouched — their source_library_id goes NULL via the FK (C1/OQ5). Returns
// true on 204 so the manager can roll back an optimistic removal.
export async function deleteLibraryApp(id: string): Promise<boolean> {
  return boolRequest(`/api/library/${id}`, 204, { method: 'DELETE' });
}

// setLibraryOrder persists the admin browse order (admin only) — the same
// whole-array contract as setCategoryOrder/setLayout. `order` is the list of offer
// ids, position 0 first. Returns true on 204 so the manager can roll back.
export async function setLibraryOrder(order: string[]): Promise<boolean> {
  return boolRequest('/api/library/order', 204, { method: 'PUT', json: { order } });
}

// setDensityPref persists the current user's tile density (v16, OQ-9: per user,
// server-side) via PATCH /api/me. Same contract as setThemePref: true on 200. A
// backend without the field answers 400 → false; the caller keeps the choice on
// the device instead of reverting, because per-device still works.
export async function setDensityPref(pref: 'large' | 'compact' | 'list'): Promise<boolean> {
  return boolRequest('/api/me', 200, { method: 'PATCH', json: { densityPref: pref } });
}

// setUptimeDisplayPref persists whether this user sees the per-tile uptime
// sparkline (cap6 v2) via PATCH /api/me. Session-gated server-side. Returns true
// on 200 so the caller can roll back an optimistic update (AC-022).
export async function setUptimeDisplayPref(show: boolean): Promise<boolean> {
  return boolRequest('/api/me', 200, { method: 'PATCH', json: { showUptimeDisplay: show } });
}

// refreshStatus (SPEC-v24 §12.3, OQ-5) asks the backend to re-poll Gatus NOW —
// POST /api/status/refresh — rather than refetching the same stale payload. The
// backend answers 200 {as_of} when Gatus replied (the snapshot was replaced) and
// 503 {error, as_of} when it could not be reached (the last good snapshot and
// its as_of still stand). An older backend without the route answers 404, which
// the caller treats like unreachable. `asOf` is passed through so the provider
// can tell "re-polled, fresh" from "re-polled, nothing newer" by comparing it
// with the previous value.
export type RefreshStatusResult = { ok: boolean; status: number; asOf?: string };
export async function refreshStatus(): Promise<RefreshStatusResult> {
  const { status, res } = await request('/api/status/refresh', { method: 'POST' });
  let asOf: string | undefined;
  if (res && (status === 200 || status === 503)) {
    try {
      const body = (await res.json()) as { as_of?: string };
      if (typeof body.as_of === 'string') asOf = body.as_of;
    } catch {
      /* non-JSON body — treat as no as_of */
    }
  }
  return asOf === undefined ? { ok: status === 200, status } : { ok: status === 200, status, asOf };
}

// setThemePref persists the current user's theme choice (v3) via PATCH /api/me.
// Session-gated server-side (a user sets only their own theme); an invalid value
// is rejected 400. Returns true on 200 so the caller can roll back an optimistic
// update — same shape as setFavorite/setLayout.
export async function setThemePref(pref: ThemePref): Promise<boolean> {
  return boolRequest('/api/me', 200, { method: 'PATCH', json: { themePref: pref } });
}

// ---------------------------------------------------------------------------
// SPEC-kid-accounts §7 — the admin Accounts API (all admin-only server-side;
// every {id} is a kid — an adult's id is a 404). The contract is homepad-api's
// internal/api/admin_accounts.go, which wins over the spec table where they
// differ: the lists are bare JSON arrays, list rows carry avatarColor plus
// `email` (adults only) or `appCount`/`deviceCount` (kids only), PATCH refuses
// `password`, and a duplicate kid name (case-insensitive) is a 409.
// ---------------------------------------------------------------------------

// One row of GET /api/admin/accounts, and the body of the kid create/update
// responses. `lastSeenAt` is the most recent use of any live session (null if
// none). `avatarColor` is an accent id (theme/accent.ts); the server defaults a
// kid to `blue`, and an adult's may be "".
export type Account = {
  id: string;
  name: string;
  role: Role;
  lastSeenAt: string | null;
  email?: string;
  avatarColor: string;
  appCount?: number;
  deviceCount?: number;
  // SPEC-password-reset-link AC-021 — false for kids and SSO-only accounts,
  // which get no Make a reset link.
  hasPassword?: boolean;
};

// One signed-in device of a kid. `id` is the session's opaque handle — never the
// token or its hash — and is what revokeKidSession takes.
export type KidDevice = {
  id: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
};

const kidPath = (id: string) => `/api/admin/kids/${encodeURIComponent(id)}`;

// jsonOrThrow — the rejecting-read convention: any non-200
// (or a network failure) throws, so the caller renders its error state instead
// of an empty list that would read as "no accounts".
async function jsonOrThrow<T>(path: string): Promise<T> {
  const { status, res } = await request(path);
  if (!res) throw new Error('network error');
  if (status !== 200) throw new Error(await errorText(res));
  return (await res.json()) as T;
}

// A 200 that isn't the documented shape (an older backend's SPA fallback, a
// proxy page) rejects like any other failure, so the caller shows its error
// state; handed on as-is, a non-array reached `.map` and unmounted the panel.
function arrayOrThrow<T>(data: unknown): T[] {
  if (!Array.isArray(data)) throw new Error('unexpected response');
  return data as T[];
}

// listAccounts — every account (UX §2). Adults are listed only (spec §10).
export async function listAccounts(): Promise<Account[]> {
  return arrayOrThrow<Account>(await jsonOrThrow<unknown>('/api/admin/accounts')).map(withRole);
}

// createKid — a kid needs only a name (AC-001). 201 with the new account; a 409
// means another kid already has that name (case-insensitive), a 400 that the
// name is not 1–40 characters.
export async function createKid(name: string, avatarColor: string): Promise<Result & { account?: Account }> {
  return resultRequest('/api/admin/kids', 201, { method: 'POST', json: { name, avatarColor } }, (d) => ({
    account: d as Account,
  }));
}

// updateKid — rename or recolor a kid. Only the fields given are sent; the
// server refuses `password` (kids sign in only through sign-in-here).
export async function updateKid(
  id: string,
  patch: { name?: string; avatarColor?: string },
): Promise<Result & { account?: Account }> {
  return resultRequest(kidPath(id), 200, { method: 'PATCH', json: patch }, (d) => ({ account: d as Account }));
}

// deleteKid — removes the kid with its sessions, favorites and allow-list
// (AC-014). True on 204.
export async function deleteKid(id: string): Promise<boolean> {
  return boolRequest(kidPath(id), 204, { method: 'DELETE' });
}

// kidServices — the ids on a kid's allow-list. `null` is the server's empty
// list (a nil Go slice); a MISSING key is not "no apps" and rejects, so the
// editor can never save an empty list over a real one it failed to read.
export async function kidServices(id: string): Promise<string[]> {
  const data = await jsonOrThrow<{ serviceIds?: unknown }>(`${kidPath(id)}/services`);
  if (data.serviceIds === null) return [];
  return arrayOrThrow<string>(data.serviceIds);
}

// setKidServices — a whole-set replace, like setLayout. `serviceIds` is always
// sent: the server treats a missing key as a 400, and `[]` as "no apps".
export async function setKidServices(id: string, serviceIds: string[]): Promise<boolean> {
  return boolRequest(`${kidPath(id)}/services`, 204, { method: 'PUT', json: { serviceIds } });
}

// kidSessions — a kid's signed-in devices, most recently used first.
export async function kidSessions(id: string): Promise<KidDevice[]> {
  return arrayOrThrow<KidDevice>(await jsonOrThrow<unknown>(`${kidPath(id)}/sessions`));
}

// revokeKidSession — signs one device out; its next request is a 401 (AC-012).
export async function revokeKidSession(id: string, sessionId: string): Promise<boolean> {
  return boolRequest(`${kidPath(id)}/sessions/${encodeURIComponent(sessionId)}`, 204, { method: 'DELETE' });
}

// signInHere — ends the CALLER's admin session on this device and sets the
// kid's session cookie in the same response (AC-009). The server does the swap;
// on true the caller reloads into the kid's dashboard.
export async function signInHere(id: string): Promise<boolean> {
  return boolRequest(`${kidPath(id)}/sign-in-here`, 204, { method: 'POST' });
}

// ---------------------------------------------------------------------------
// SPEC-household-basics §7 — invites. An admin makes a one-time link for an
// adult (admin-only routes); the adult opens it and joins (public routes, rate
// limited). The token is returned once, by createInvite, and travels only in
// POST bodies and the link's URL fragment — never a path or a query string.
// The member role is `member` (18.4.0); an older API's `user` is read as it.
// ---------------------------------------------------------------------------

export type InviteRole = 'admin' | 'member';

// One row of GET /api/admin/invites: pending only, newest first.
export type Invite = {
  id: string;
  name: string;
  role: InviteRole;
  createdAt: string;
  expiresAt: string;
  createdBy: { id: string; name: string };
};

// The POST /api/admin/invites response: the invite plus its token, once.
export type CreatedInvite = Omit<Invite, 'createdBy'> & { token: string };

// What POST /api/invites/lookup tells the invitee.
export type InviteInfo = { name: string; role: InviteRole; inviterName: string; expiresAt: string };

// createInvite — 201 with the token; 400 for a bad name or role; 409 with
// "account limit reached (limit N)" at HOMEPAD_MAX_ACCOUNTS.
export async function createInvite(name: string, role: InviteRole): Promise<Result & { invite?: CreatedInvite }> {
  return resultRequest('/api/admin/invites', 201, { method: 'POST', json: { name, role } }, (d) => ({
    invite: withRole(d as CreatedInvite),
  }));
}

// listInvites — rejects on any failure, like listAccounts, so Accounts shows its
// error state instead of an empty list.
export async function listInvites(): Promise<Invite[]> {
  return arrayOrThrow<Invite>(await jsonOrThrow<unknown>('/api/admin/invites')).map(withRole);
}

// revokeInvite — the link stops working. True on 204; 404 when it is no longer
// pending.
export async function revokeInvite(id: string): Promise<boolean> {
  return boolRequest(`/api/admin/invites/${encodeURIComponent(id)}`, 204, { method: 'DELETE' });
}

// lookupInvite — 200 for a live link; every dead link (unknown, used, revoked,
// expired) is the same 404; 429 when rate limited.
export async function lookupInvite(token: string): Promise<Result & { invite?: InviteInfo }> {
  return resultRequest('/api/invites/lookup', 200, { method: 'POST', json: { token } }, (d) => ({
    invite: withRole(d as InviteInfo),
  }));
}

// acceptInvite — creates the adult with the invite's role and signs them in:
// 201 with the /api/me body and the session cookie. Never sends a role: the
// server refuses one (400). 409 when the email already has an account.
export async function acceptInvite(body: {
  token: string;
  email: string;
  password: string;
  name: string;
}): Promise<Result & { user?: User }> {
  return resultRequest('/api/invites/accept', 201, { method: 'POST', json: body }, (d) => ({ user: withRole(d as User) }));
}

// ---------------------------------------------------------------------------
// SPEC-household-manage-adults §7 — Adults. An admin changes another adult's
// role or removes them (admin-only routes). A 409 carries a JSON code: "self"
// (your own account) or "last_admin" (Homepad keeps at least one admin).
// ---------------------------------------------------------------------------

export type AdultConflict = 'self' | 'last_admin';
export type AdultChange = Result & { code?: AdultConflict };

const adultPath = (id: string) => `/api/admin/accounts/${encodeURIComponent(id)}`;

// withConflictCode reads the 409 body's {"error": code} into `code`.
function withConflictCode<T extends Result>(r: T): T & { code?: AdultConflict } {
  if (r.status !== 409 || !r.error) return r;
  try {
    const code = (JSON.parse(r.error) as { error?: unknown }).error;
    if (code === 'self' || code === 'last_admin') return { ...r, code };
  } catch {
    // A 409 that isn't JSON has no code.
  }
  return r;
}

// setAccountRole — 200 with the account row. Signs that person out
// everywhere (Q2). 400 for a bad role, 404 when the id is not an adult.
export async function setAccountRole(id: string, role: InviteRole): Promise<AdultChange & { account?: Account }> {
  return withConflictCode(
    await resultRequest(adultPath(id), 200, { method: 'PATCH', json: { role } }, (d) => ({ account: withRole(d as Account) })),
  );
}

// removeAccount — 204. Their sessions, favorites and settings go, and so do
// the invites they made (Q3). 404 when the id is not an adult.
export async function removeAccount(id: string): Promise<AdultChange> {
  return withConflictCode(await resultRequest(adultPath(id), 204, { method: 'DELETE' }));
}
