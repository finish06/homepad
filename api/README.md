<p align="center">
  <img src="https://img.shields.io/badge/Go-1.25-00ADD8?logo=go&logoColor=white" alt="Go 1.25">
  <img src="https://img.shields.io/badge/Postgres-backed-336791?logo=postgresql&logoColor=white" alt="Postgres">
  <img src="https://img.shields.io/badge/auth-local%20%2B%20PocketID%20OIDC-6366f1" alt="Local + PocketID OIDC">
  <img src="https://img.shields.io/badge/license-MIT-green" alt="MIT License">
</p>

# Homepad API (`api/`)

> **Looking for Homepad itself?** This is its backend. To run Homepad, use the
> [quickstart](../README.md#quickstart): one compose file
> with published images for amd64 and arm64, and no build. Website:
> [gethomepad.dev](https://gethomepad.dev) · live demo:
> [demo.gethomepad.dev](https://demo.gethomepad.dev).
>
> Image: `ghcr.io/finish06/homepad-api:<version>`, tagged with the same version
> as `ghcr.io/finish06/homepad`.

Backend (Go) for **homepad** — the self-hosted homelab launcher with live uptime
badges. Serves the shared service catalog, per-user favorites & ordering, admin
catalog CRUD, and both auth paths; polls [Gatus](https://github.com/TwiN/gatus)
server-side so the browser never sees the Gatus URL.

This folder is the API half of the `homepad` repo. The web app (React + Vite)
is at the [repo root](../README.md). The API used to be its own repo,
`homepad-api`, which is now archived. Go module:
`github.com/finish06/homepad/api`. How to run both halves together is in
[`docs/development.md`](../docs/development.md#develop).

> **Spec:** [`specs/v1-launcher.md`](../specs/v1-launcher.md)
> **Test plan:** [`specs/test-plan-v1.md`](../specs/test-plan-v1.md)

## Status

✅ **Alpha-complete.** Every acceptance criterion this repo owns (A1, A4, A5, A6,
A9, A10, A11-backend) is implemented and green against real Postgres — no `501`
stubs remain. `go test ./...` is green against real Postgres; `go vet ./...` clean.

## What it does

- **Auth** — local register / login / logout (bcrypt, persistent sessions) **and**
  PocketID OIDC (Authorization Code + PKCE, ID-token verified on stdlib crypto,
  account-link by verified email, admin role from the OIDC group). OIDC is fully additive
  and only active when `OIDC_ENABLED=true`.
- **Sessions** — stored in Postgres (migration `0017`), so a restart or deploy
  does not sign anyone out. Only `sha256(token)` is stored, never the token. The
  `homepad_session` cookie is HttpOnly, SameSite=Lax, `Max-Age` 30 days, and
  sliding: the first request a minute or more after the last write extends the
  expiry and re-issues the cookie (so polling writes at most once a minute per
  session). Logout deletes the row; expired rows are swept hourly. Kid sessions
  last 180 days, also sliding.
- **Kid accounts** — a third role, `kid` (migration `0018`), created by an
  admin with just a name: no email, no password, and no way to sign in except
  an admin's "sign in this device as …". A kid sees only the services on its
  allow-list; every catalog read is filtered server-side through
  `storage.VisibleServiceIDs`, and every catalog, library, layout, icon-write,
  admin and settings write is 403. A kid may change its favorites (allowed
  apps only) and its theme. `internal/api/routes_test.go` classifies every
  route and probes each one with a kid session; a new route that is not
  classified there fails the build.
- **Catalog** — one service list for the household; order-aware
  `GET /api/services` merges each user's saved layout. Admin-only create /
  edit / delete (non-admin → 403). No account owns the catalog (migration
  `0021`, 18.0.0), so deleting an account never deletes an app. Slugs and
  section names are unique across the catalog.
- **Overlay sign-in** — each app has `iframeSameOrigin` (migration `0023`,
  18.0.0), the tile editor's "Let this app keep its sign-in". The overlay
  keeps the app's own origin only when it is on. Admins set it on
  `POST`/`PATCH /api/services`; anything but `true` or `false` is a 400. The
  upgrade turns it on for apps already set to Inline overlay. New apps start
  with it off.
- **Migrations** — each `migrations/*.up.sql` runs once, in order, and is
  recorded in `schema_migrations`, all in one transaction under an advisory
  lock. A failed file records nothing, so the next boot tries again. `0021`
  is one way: take a database dump before upgrading to 18.0.0.
- **Per-user state** — favorites and personal sort order, persisted in Postgres.
- **Status poller** — polls Gatus on an interval (≤30s, status `as_of` exposed)
  and serves status per service; Gatus unreachable → all `UNKNOWN`, never a 5xx.
- **A11** — the Gatus URL is never present in any API response.
- **Status widgets** — a few numbers on tiles (Jellyfin, Sonarr, Radarr), a
  clock and the weather, fetched by this server and never by the browser
  (migration `0020`, `internal/widgets`). Every request goes through one guarded
  client: http/https only, no redirects, 5s per request, 1 MiB bodies, and no
  link-local or cloud metadata address (checked on the resolved IP). Keys are
  write-only and sealed with AES-256-GCM under `HOMEPAD_SECRET_KEY` (64 hex
  characters, e.g. `openssl rand -hex 32`); without it, the API refuses to store
  a key and keyless widgets still work. Kids get no widget data. The favicon
  fetcher uses the same client.

### Endpoints

```
POST   /api/register            GET  /api/me
POST   /api/login               POST /api/logout
GET    /api/auth/config         GET  /api/auth/oidc/login        (404 while OIDC off)
                                GET  /api/auth/oidc/callback      (404 while OIDC off, except a test sign-in)
GET    /api/services            POST   /api/services             (admin)
PUT    /api/layout              PATCH  /api/services/{id}         (admin)
                                DELETE /api/services/{id}         (admin)
GET    /api/status              POST   /api/status/refresh        (re-poll Gatus now)
```

Admin Accounts API (all admin-only; `{id}` is always a kid — an adult's id is 404):

```
GET    /api/admin/accounts                      [{id, name, role, lastSeenAt, …}]
POST   /api/admin/kids                          {name, avatarColor?} → 201
PATCH  /api/admin/kids/{id}                     {name?, avatarColor?}
DELETE /api/admin/kids/{id}                     → 204 (sessions, favorites, allow-list go too)
GET    /api/admin/kids/{id}/services            {serviceIds: [...]}
PUT    /api/admin/kids/{id}/services            {serviceIds: [...]} whole-set replace → 204
GET    /api/admin/kids/{id}/sessions            [{id, userAgent, createdAt, lastSeenAt}]
DELETE /api/admin/kids/{id}/sessions/{sid}      → 204 (the device's next request is 401)
POST   /api/admin/kids/{id}/sign-in-here        ends the admin's session, sets the kid's → 204
```

Managing adults (admin-only; `{id}` is always an adult, so a kid's id is 404):

```
PATCH  /api/admin/accounts/{id}                 {role: "admin"|"user"} → 200 account row
DELETE /api/admin/accounts/{id}                 → 204 (sessions, favorites, order, settings go too)
```

A role change signs that person out everywhere. A removal also revokes the
invites they made. Neither touches the shared app list or any kid. An admin
can't act on their own account (409 `{"error":"self"}`), and Homepad always
keeps one admin (409 `{"error":"last_admin"}`).

Backup, restore and Homepage import (all admin-only; SPEC-backup-import):

```
GET    /api/admin/export?people=true|false            the backup file (JSON, schema v2)
POST   /api/admin/restore/preview?mode=merge|replace  body: the backup → Plan
POST   /api/admin/restore?mode=…&plan={planHash}      same body → Result, or 409 + new Plan
POST   /api/admin/import/homepage/preview             {services, bookmarks?, settings?} → Plan
POST   /api/admin/import/homepage?plan={planHash}     same body → Result, or 409 + new Plan
```

A preview changes nothing. An apply re-plans inside one transaction holding an
advisory lock, refuses with 409 when the plan changed since the preview, and
writes everything or nothing. Every write lands in the household's catalog,
whichever admin runs it. A backup holds no ids, password hashes,
sessions, OIDC or env config, or the Gatus URL; its JSON Schema is
[`docs/schema/homepad-backup-v2.json`](docs/schema/homepad-backup-v2.json).
18.0.0 writes `schemaVersion` 2, with the same keys as version 1
([`homepad-backup-v1.json`](docs/schema/homepad-backup-v1.json)), plus an
optional `iframeSameOrigin` on each app; it still restores version 1 files. A
file without `iframeSameOrigin` leaves an existing app's value alone, and a new
app gets `false`. Homepad 17.x refuses a version 2 file.
Homepage `widget`, `widgets` and `providers` values are dropped while parsing
and never stored, logged or returned. `url` and `icon` written by these routes
are always `http(s)` or empty. A restored `icon` that isn't is skipped with
`icon_unsupported`: an existing app or offer keeps the icon it has, and a new
one gets none. Limits: a backup up to 16 MB, each Homepage file
up to 1 MB, at most 1,000 apps, 200 sections, 1,000 offers and 100 kids.

Status widgets (SPEC-status-widgets §7):

```
GET    /api/widgets/info                        clock, weather, health, web search (any session, kids too)
GET    /api/admin/widgets/kinds                 (admin) {secretKeySet, kinds: [...]}
GET    /api/services/{id}/widget                (admin) config; the key is only `hasSecret`
PUT    /api/services/{id}/widget                (admin) {kind, address, secret?, fields, intervalS, …}
DELETE /api/services/{id}/widget                (admin) → 204
POST   /api/services/{id}/widget/test           (admin) unsaved values → {ok, version, fields} | {ok:false, error}
GET    /api/admin/geocode?q=                    (admin) place search for the weather
```

`GET /api/services` carries `widget: {kind, state, asOf, fields}` on a service
with an enabled widget, for adults only. `PATCH /api/admin/settings` takes the
health (`healthEnabled`, default on), clock, weather and web search settings
and echoes them in a `widgets` block; `/api/widgets/info` carries
`health: {enabled}`.

Each person hides widgets for themselves (SPEC-health-widget, migration
`0026`). `GET /api/me` carries `hiddenWidgets`, a list of `clock`, `weather`,
`health`, `healthDetails` (the health widget's counts and meter) and `tiles`
(the numbers on tiles), always in that order. `PATCH /api/me {hiddenWidgets}`
replaces the whole list; an unknown key, a duplicate, a non-string or more than
16 entries is a 400. Kids can't change it (403); a new kid starts with
`["health"]`.

`showHealthBar` and `showWidgets` are deprecated and go away in 19.0.0. Until
then `GET /api/me` works them out from the list, and `PATCH /api/me` still
takes them, with a `Warning: 299` header: `showHealthBar` adds or removes
`healthDetails`, `showWidgets` all of `clock`, `weather` and `tiles`. A body
with both `hiddenWidgets` and an old field is a 400. Every write keeps the old
`show_health_bar` / `show_widgets` columns in step, so an older image rolled
back to still shows each person what they chose.

Kid names are 1–40 characters and unique among kids (case-insensitive);
`avatarColor` is one of the frontend accent ids (`blue`, `teal`, `green`,
`yellow`, `orange`, `red`, `pink`, `purple`; default `blue`). A session `id` is
an opaque handle, never the token or its hash.

Invites and sign-up (SPEC-household-basics):

```
GET    /api/auth/config                         {oidcEnabled, registration, setupNeeded}   (public)
POST   /api/admin/invites                       {name, role} → 201 {id, name, role, createdAt, expiresAt, token}
GET    /api/admin/invites                       pending only, newest first (no token)
DELETE /api/admin/invites/{id}                  → 204; 404 when not pending
POST   /api/invites/lookup                      {token} → {name, role, inviterName, expiresAt}   (public)
POST   /api/invites/accept                      {token, email, password, name?} → 201 /api/me body + session   (public)
```

- `HOMEPAD_REGISTRATION` defaults to `invite_only`. The first adult account
  always registers and becomes admin, in every mode, and exactly one wins a
  race (one advisory lock serializes every account insert). After that, an
  admin adds adults with invites; `open` still lets anyone register.
- An invite is for `admin` or `user`, never `kid`, works once and lasts 7
  days. The token is 32 random bytes, base64url, returned once on create;
  only its SHA-256 is stored (migration `0019`). Every dead token (unknown,
  malformed, expired, used, revoked) gets the same 404 at lookup and accept.
  Accept takes its role from the invite; any other field is a 400.
- Lookup and accept share one per-client limit: 30 a minute, burst 10, then
  429 with `Retry-After` (see Sign-in limits below).
- `HOMEPAD_MAX_ACCOUNTS` caps all accounts plus pending invites (unset or `0`:
  no limit; anything else that isn't a whole number stops the API). At the
  cap, kid create, invite create, `open` register and OIDC auto-create answer
  409 `account limit reached (limit N)`. Accepting an invite and the first
  account are never refused.
- Every catalog write acts on the shared catalog for every admin, not just
  the first (#87). Those routes are their own class in `server.go`, and
  `second_admin_test.go` probes each one as a second admin.
- OIDC links or creates an account by email only when the provider's
  `email_verified` claim is true (#89).
- Under `invite_only`, OIDC creates an account only for a new identity in
  `OIDC_ADMIN_GROUP` (admin) or `OIDC_MEMBER_GROUP` (member); an empty
  install only through the admin group. An identity whose verified email
  matches an existing adult always signs in. Under `open`, anyone else is a
  member, as before.
- Every OIDC callback failure, and the start route's own limit, redirect to
  `/#signin-error=<code>`: `email_unverified`, `not_invited`,
  `account_limit`, `sso_failed` or `too_many`. None renders a text page.

Server settings (SPEC-admin-server-settings, migration `0024`), admin only:

```
GET    /api/admin/server-settings                 → {envOnly, settings:[Setting]}
PATCH  /api/admin/server-settings                 {set:{KEY:value}, confirm?:[code], oidcTest?:token} → GET body (+ warnings)
DELETE /api/admin/server-settings/{key}           ?confirm=a,b&oidcTest=… → GET body
POST   /api/admin/server-settings/oidc/test       {set:{OIDC_*:value}} → {id, authorizeUrl}
GET    /api/admin/server-settings/oidc/test/{id}  → {state: pending|passed|failed, token?, message?}
GET    /api/admin/env-config                      deprecated (until 19.0.0); unchanged
```

- For each key the server uses a value saved in the UI (`server_settings`,
  or `system_settings.status_degraded_ms` for `GATUS_DEGRADED_MS`), else the
  env var, else the default. Handlers read one live snapshot (an
  `atomic.Pointer`), so a save applies on the next request. Each process
  re-reads the table every 25 seconds, so other replicas follow.
- `HOMEPAD_SETTINGS_FROM_ENV_ONLY=true` (also `1`, `yes`, `on`) ignores every
  saved value; PATCH is 409 `env_only`, DELETE still works.
- The OIDC client secret is sealed with `HOMEPAD_SECRET_KEY` (AAD
  `server_settings:OIDC_CLIENT_SECRET`) and is never returned or logged.
- Save-time checks (OIDC discovery, the Gatus address) and the OIDC provider
  and Gatus poller use the guarded outbound client.
- A junk `HOMEPAD_MAX_ACCOUNTS` or `HOMEPAD_TRUSTED_PROXIES` in env still stops
  the API, unless a good value is saved in the UI. A saved account limit that
  fails validation stops it too; other bad saved values are ignored with a
  warning.
- The full contract is §7 of `specs/SPEC-admin-server-settings.md`.

Sign-in limits (SPEC-signin-hardening), in memory and per process (a restart
clears them; two replicas each keep their own):

| Route | Per client | Also |
|---|---|---|
| `POST /api/login` | 10 a minute, burst 10 | 10 failures for one email in 15 minutes lock it for 15 minutes, right password or not |
| `POST /api/register` | 5 a minute, burst 5 | |
| `POST /api/invites/lookup`, `/accept` | 30 a minute, burst 10, one bucket | |
| `POST /api/password-resets/lookup`, `/accept` | 30 a minute, burst 10, one bucket | |
| `GET /api/auth/oidc/login` | 20 a minute, burst 10 | over it: 302 to `/#signin-error=too_many` |

- Login, register and the two accept routes run bcrypt. They share a process
  ceiling of 120 a minute, burst 20, which bounds bcrypt work. The two lookup
  routes run no bcrypt and don't spend it. They share their own process
  ceiling of 600 a minute, burst 60. Over a limit: 429, `Retry-After` in
  whole seconds, body `too many attempts`.
- The ceiling trades availability for bounded CPU. It is one bucket for
  everyone. A few clients sending at their full per-client rate can keep it
  empty. While they do, every password sign-in, registration and accept gets
  429. Single sign-on and signed-in sessions keep working.
- The client is the TCP peer. `X-Forwarded-For` counts only when the peer is
  in `HOMEPAD_TRUSTED_PROXIES` (addresses, CIDR ranges or hostnames,
  comma-separated; hostnames resolve at startup and every 5 minutes); then
  the client is the right-most entry that isn't a trusted proxy. `X-Real-IP`
  is never read. Unset, every request through one proxy shares one limit. A
  value that doesn't parse stops the API. A list saved in Admin Panel →
  System replaces it live: the new hostnames resolve before the swap, and the
  refresh loop restarts for the new list.
- A hostname that doesn't resolve at startup is tried again every 10 seconds
  until it resolves once. Then it follows the 5-minute refresh. Until then,
  every client behind that proxy shares one limit. The log says so at most
  once every 5 minutes.
- An IPv4 client is its own address. An IPv6 client is its /64, because one
  home or cloud host usually holds a whole /64. An IPv4-mapped IPv6 address
  counts as IPv4.
- The log names the limited client at most once a minute per key, and says
  `login locked for an email` without the email.

The email lock. Ten wrong passwords for one email in 15 minutes lock that
email out of password sign-in for 15 minutes. The lock refuses the right
password too. It answers the same for an email with no account, so it never
shows which emails exist. Anyone who knows an adult's email can lock them
out this way, again and again. The lock touches only password sign-in. To
get back in:

- Wait 15 minutes.
- Sign in with single sign-on, if the account uses it.
- Ask an admin for a reset link. Setting a password with a live link clears
  the lock at once. A dead link clears nothing.
- Change your password on a device that is still signed in. That clears the
  lock too.
- Restarting the API clears every lock.

Password reset links and changing your own password (SPEC-password-reset-link):

```
POST   /api/admin/accounts/{id}/reset-link      (admin) → 201 {id, expiresAt, token}; 404 not an adult; 409 {"error":"self"|"sso_account"}
POST   /api/password-resets/lookup              {token} → {email, name, expiresAt}   (public)
POST   /api/password-resets/accept              {token, password} → 200 /api/me body + session   (public)
POST   /api/me/password                         {currentPassword, newPassword} → 204; 403 {"error":"wrong_password"}; 409 {"error":"sso_account"}
```

- A reset link is for another adult with a password: not yourself (use
  `POST /api/me/password`), not a kid, not an account that only uses single
  sign-on. It works once, for 24 hours. A new link revokes the earlier one.
  The token follows the invite rules: 32 random bytes, base64url, returned
  once, only its SHA-256 stored (migration `0022`), one 404 for every dead
  link. Making a link changes nothing until it is used.
- Accept sets the password, ends every session of that account, and signs
  this device in. Lookup and accept share their own per-client limit.
- Change password ends every other session of the account and keeps this
  one. Five wrong current passwords in 15 minutes lock it for that account
  for 15 minutes (429 with `Retry-After`).
- `GET /api/me` and each `GET /api/admin/accounts` row carry `hasPassword`:
  false for kids and for accounts that only use single sign-on.
- The only admin forgot their password: run
  `docker compose exec api /homepad-api reset-link you@example.com` on the
  server. It prints a one-time `/#reset=…` path and its expiry; put your
  Homepad address in front of it. It exits 1, with the reason on stderr, for
  an email with no adult account or an account that only uses single
  sign-on. The link goes to stdout only and is never logged.

`GET /api/services` carries `responseTimeMs` per service — the latest Gatus
check's response time — **only when there is one**; the key is omitted (never
`0`) for unmonitored services or when Gatus reported no duration.
A service whose latest check **succeeded but took longer than `GATUS_DEGRADED_MS`**
(default `1000`; `0` disables) reads `DEGRADED` — "Slow" on the tile. Gatus has
no degraded state of its own; homepad derives it from the reported duration.
Admins can change the threshold at runtime from the System panel: it is
`statusDegradedMs` on `GET /api/system/config` (the effective value) and
`PATCH /api/admin/settings` (migration `0014`); a saved value wins over the env
var and applies to the next poll with no restart.
`POST /api/status/refresh` re-polls Gatus synchronously: `200 {as_of}` when it
answered, `503 {error, as_of}` when it could not be reached (the last good
snapshot and its `as_of` stand).

`GET /api/me` / `PATCH /api/me` carry `densityPref` (`large|compact|list`, default
`compact`) alongside `themePref`. PATCH takes either or both fields; only the
fields present are validated and written.

`categories.tilesAcross` is a box's width setting, the most tiles in one row:
`0` (Auto) or `1`–`6`; a new box is Auto (SPEC-box-layout-fill §5).
`PATCH /api/categories/{id} {tilesAcross}` rejects anything else with 400
("tilesAcross must be 0 (Auto) or 1 to 6"). Migration `0027` added it and mapped
each span (3→2, 4→3, 6→4, 12→Auto).

`categories.gridWidth` is the older **12-column span** — `3`, `4`, `6` or `12` —
kept in step with `tilesAcross` until 19.0.0 so an 18.17.0 web app still works
(0→12, 1–2→3, 3→4, 4→6, 5–6→12). `PATCH {gridWidth}` (an 18.17.0 client) still
takes a span and sets the matching `tilesAcross`; with both fields,
`tilesAcross` wins. When the two disagree on read (18.17.0 changed the span
after a rollback), `gridWidth` wins. Migration `0013` remapped the old 1–8 tile
counts to spans and kept the old value in `grid_width_legacy`.

## Demo mode

Demo mode is for the public demo, [demo.gethomepad.dev](https://demo.gethomepad.dev),
and nothing else. **A household should never set it.** Every visitor signs in
as the same admin, so demo mode turns off what one visitor could use to lock
out the others or reach the server. Spec:
[`specs/SPEC-demo-mode.md`](../specs/SPEC-demo-mode.md).

| Variable | Default | What it does |
|---|---|---|
| `HOMEPAD_DEMO` | off | `true`, `1`, `yes` or `on` turns demo mode on. `false`, `0`, `no`, `off` or unset is off. Any other value stops the API. |
| `HOMEPAD_DEMO_EMAIL` | `homepad@gethomepad.dev` | The shared login. Read only in demo mode. A bad email stops the API. |
| `HOMEPAD_DEMO_PASSWORD` | `homepad1` | Its password, 8 to 72 bytes. Read only in demo mode. It is never logged. |

A changed demo password takes effect on an empty database or at the next
reset. A changed demo email takes effect only on an empty database: on one
with users, every reset is skipped (the oldest account isn't the demo
account) until the database is empty again.

With demo mode on:

- **Seed.** When the database has no users, boot makes the demo login (an
  admin) and the demo board: 12 sections and 52 apps. Each app's Gatus key is
  `demo_<slug>`. If the catalog isn't empty, only the login is made.
- **Sign-in.** The demo login is never locked after wrong passwords and skips
  the per-client limit. It still counts against the process-wide limit. Every
  other account keeps both.
- **Turned off.** Changing the demo account's password, a reset link for it,
  and changing its role or removing it. The server settings and
  `GET /api/admin/env-config`, for everyone. These answer 403
  `This is turned off in the demo.` Everything else works as for any admin.
- **Outbound.** Widgets, favicons, weather, sign-in and Gatus can fetch only
  public addresses. On top of what every install refuses (link-local and the
  cloud metadata address, multicast, unspecified), demo mode refuses:
  - private `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`;
  - loopback `127.0.0.0/8` and `::1`;
  - carrier-grade NAT `100.64.0.0/10`;
  - `0.0.0.0/8`, `192.0.0.0/24`, `198.18.0.0/15`, and `240.0.0.0/4` with
    `255.255.255.255`;
  - documentation `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24` and
    `2001:db8::/32`, and the old 6to4 relay `192.88.99.0/24`;
  - unique-local `fc00::/7`, site-local `fec0::/10` and Teredo `2001::/32`;
  - any of these, or a link-local, multicast or unspecified address, inside
    an IPv4-mapped, NAT64, IPv4-compatible (`::a.b.c.d`) or 6to4
    (`2002::/16`) address.

  The check is on the resolved address, so a name that resolves to one of
  these is refused too.
- **Reset.** Every 6 hours the API wipes every table and seeds it again, in
  one transaction. Everyone is signed out. It skips the reset, and logs so,
  when the oldest account isn't the demo account. The 6 hours is fixed.

The boot log says demo mode is on, in one line that starts `demo: on for`.

### On Cloud Run

The demo runs on Google Cloud Run: the web, the API and Postgres in one
instance. Set the API container's env like this:

```
HOMEPAD_DEMO=true
HOMEPAD_TRUSTED_PROXIES=127.0.0.1,169.254.0.0/16
PORT=8080
GATUS_BASE_URL=https://gethomepad-status.web.app
HOMEPAD_MAX_ACCOUNTS=12
DATABASE_URL=<the Postgres sidecar>
```

- **One instance at most.** Each instance has its own database.
- **`HOMEPAD_TRUSTED_PROXIES`.** The web container talks to the API on
  `127.0.0.1`, and Cloud Run's own proxy is link-local. With this list the
  sign-in limit keys on each visitor. Unset, every visitor shares one limit,
  and the boot line says so.
- **Gatus.** The checks for the board are in
  [`deploy/demo/gatus-endpoints.json`](../deploy/demo/gatus-endpoints.json),
  one per app. A test keeps the file in step with the board. The demo reads a
  public copy of their results at `GATUS_BASE_URL`.

## Layout

```
cmd/homepad-api/        entry point (opens Store, migrates, starts Poller)
internal/api/           HTTP router + handlers (+ integration tests)
internal/oidc/          PocketID OIDC: discovery, PKCE, ID-token verify, JWKS
internal/gatus/         Gatus client + status poller
internal/session/       session store: Postgres (production) + in-memory (tests)
internal/storage/       Postgres access + migrations
internal/transfer/      backup, restore and Homepage import: plans and apply
internal/dbguard/       refuses to run tests against a non-test database
internal/testsupport/   test harness (httptest server, Gatus + IdP stubs)
internal/widgets/       status widgets: guarded client, key sealer, manager, weather
internal/widgets/providers/  Jellyfin, Sonarr, Radarr
migrations/             SQL migrations
```

## Run locally

From `api/`:

```bash
make db-up         # docker compose Postgres on :5432, database homepad_test
DATABASE_URL='postgres://homepad:homepad@localhost:5432/homepad_test?sslmode=disable' \
  COOKIE_SECURE=false make run   # boots on :8080
```

The API reads settings from the shell only; `.env.example` lists them. For the
web app on top, run `npm run dev` from the repo root (see
[`docs/development.md`](../docs/development.md#develop)).

## Test

From `api/`:

```bash
go build ./...
go vet ./...
make test-db       # full suite on a throwaway Postgres, then removes it
make test          # full suite against your DATABASE_URL; refuses to run without it
make test-unit     # fast subset, no database
```

`make test` runs `go test ./... -count=1`. The database name in
`DATABASE_URL` must end in `_test`; `internal/dbguard` refuses any other.
Each test package creates and uses its own database on that server (for
example `homepad_internal_api_<hash>_test`), so packages run in parallel (#730).
It also checks the server: a fresh database gets a test mark on first use, and
a database with homepad tables but no mark is refused with the SQL that marks
it.

CI runs these from the root workflows in `.gitea/workflows/` (see its
`README.md`). This folder has no workflows of its own.

## Deploy

K8s manifests are owned by Joe (homie / SRE bot), not in this repo. This folder ships:

- `Dockerfile` (multi-stage, distroless final image, nonroot), built as the
  `homepad-api` image. One `vX.Y.Z` tag on the repo releases it with the web image.
- `.env.example` (the full env contract, incl. the `OIDC_*` values)
- [`specs/v1-launcher.md`](../specs/v1-launcher.md) § *Deployment contract*
  (canonical: image, ports, env, secrets, probes)
