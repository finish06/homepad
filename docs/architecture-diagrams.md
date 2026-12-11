# Architecture diagrams

Mermaid diagrams of how Homepad runs. Each one was traced from the code. The files it was traced from are listed under it. `docs/development.md` has a shorter overview and the local dev setup. This file goes into the request path.

Two things to know first:

- The database is Postgres, not SQLite. The API opens a `pgxpool` pool from `DATABASE_URL`.
- There is no session middleware. Each handler calls `currentUser` itself. Middleware exists only for rate limits, the kid write lock, demo mode, `oidcOn` (404 while single sign-on is off) and the anti-framing headers.

## 1. System overview

```mermaid
flowchart LR
  B["Browser<br/>React SPA"]
  W["web container<br/>nginx"]
  A["homepad-api<br/>Go net/http"]
  P[("Postgres")]
  G["Gatus"]
  O["OIDC provider"]
  X["Widget and icon targets"]

  B -->|"HTML, JS, /version.json"| W
  B -->|"/api/*"| W
  W -->|"proxy /api/ to api:8080"| A
  A -->|"pgx pool: catalog, users, sessions"| P
  A -->|"poll every 30s: /api/v1/endpoints/statuses"| G
  B -->|"full-page redirect to sign in"| O
  A -->|"discovery, token, JWKS, userinfo"| O
  A -->|"guarded outbound client"| X
```

How it works:

- The browser only talks to the web container. nginx serves the built app and falls back to `index.html` for unknown paths.
- `/api/` reaches the API in one of three ways. The compose file's own nginx config proxies it (16 MB body limit for restores). A Kubernetes ingress routes it. Or `HOMEPAD_API_UPSTREAM` makes the image write a proxy block at start.
- The API polls Gatus. The browser never sees the Gatus address.
- Widgets, favicons, the OIDC provider and the Gatus check all go through one guarded outbound client.

Sources: `nginx.conf`, `compose.yaml`, `docker-entrypoint.d/40-homepad-api-upstream.sh`, `api/cmd/homepad-api/main.go`, `api/internal/storage/storage.go` (`Open`), `api/internal/gatus/poller.go` (`FetchAll`, `Run`), `api/internal/oidc/oidc.go`, `api/internal/api/server.go` (`Deps.Outbound`).

## 2. Request middleware chain

```mermaid
flowchart TD
  R["Request reaches the API"] --> F["refuseFraming<br/>sets X-Frame-Options and CSP frame-ancestors"]
  F --> M["ServeMux<br/>Go 1.22 METHOD /path patterns"]
  M -->|"no Store or Sessions wired"| S501["501 not implemented<br/>GET /live still answers"]
  M --> C{"route class"}
  C -->|"public"| PUB{"which public route"}
  PUB -->|"register, invites, password resets"| LIM["limited or lookupLimited:<br/>per-client bucket, then ceiling"]
  PUB -->|"POST /api/login"| LH["loginHandler"]
  PUB -->|"GET /api/auth/oidc/login"| OS["oidcOn, then oidcStartLimited"]
  PUB -->|"health, live, system and auth config, OIDC callback"| NL["no rate limit"]
  C -->|"catalog-free, kid-filtered"| H["handler"]
  C -->|"kid-forbidden, admin-only, catalog-write"| K["requireNotKid<br/>kid session gets 403"]
  K --> D["notInDemo<br/>only on env-config and 5 server-settings routes, 6 in all"]
  D --> H
  LIM --> PH["public handler<br/>no session check"]
  LH --> PH
  OS --> PH
  NL --> PH
  PH --> OK
  H --> U["currentUser<br/>cookie, session lookup, user lookup, slide expiry"]
  U -->|"no live session"| E401["401 unauthorized"]
  U --> RA["requireAdmin or kid filter<br/>VisibleServiceIDs"]
  RA -->|"non-admin"| E403["403"]
  RA --> OK["store call, JSON response"]
```

How it works:

- `refuseFraming` wraps the whole mux, so every response carries the anti-framing headers.
- `router.handle` is the only place routes are registered. It applies `requireNotKid` by route class, so a handler cannot forget the kid write lock.
- Public routes skip `requireNotKid`. Only some have rate limits: register, invite and reset routes use `limited` or `lookupLimited`. `/health`, `/live`, `/api/system/config`, `/api/auth/config` and the OIDC callback have none, so they never answer 429. `POST /api/login` also has a per-email lock inside its handler. In demo mode `loginHandler` skips the per-client bucket for the demo login.
- `OIDC` login is wrapped by `oidcOn` (404 while single sign-on is off) and `oidcStartLimited`.
- Sessions are checked inside handlers, and only on non-public routes. `requireNotKid` lets a request with no session through, so the handler answers 401. Public handlers never call `currentUser`.

Sources: `api/internal/api/server.go` (`routes`, `router.handle`, `refuseFraming`), `api/internal/api/kids.go` (`requireNotKid`), `api/internal/api/ratelimit.go` (`limited`, `lookupLimited`, `perClient`, `withCeiling`, `oidcStartLimited`), `api/internal/api/demo.go` (`loginHandler`, `notInDemo`), `api/internal/api/auth.go` (`currentUser`), `api/internal/api/library.go` (`requireAdmin`).

## 3. Sign-in: password

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant A as API
  participant P as Postgres

  B->>A: POST /api/login email, password
  Note over A: per-client bucket, then process ceiling
  A->>A: email locked after 10 failures?
  A->>P: UserByEmail
  A->>A: one bcrypt compare, dummy hash if no usable account
  alt wrong password
    A-->>B: 401 invalid email or password
  else locked or over a limit
    A-->>B: 429 with Retry-After
  else ok
    A->>P: sessions.Create, lifetime by role
    A-->>B: 200 user, Set-Cookie homepad_session
  end
  B->>A: GET /api/me with cookie
  A-->>B: user, or 401
```

The adult session lasts 30 days and a kid session 180 days. Both slide. Kids have no password. An admin signs a kid in with `POST /api/admin/kids/{id}/sign-in-here`.

Sources: `api/internal/api/auth.go` (`handleLogin`, `loginPasswordOK`, `handleMe`), `api/internal/api/cookie.go` (`startSession`, `beginSession`), `api/internal/session/session.go` (lifetimes), `api/internal/api/ratelimit.go`.

## 4. Sign-in: single sign-on (OIDC)

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant A as API
  participant O as OIDC provider
  participant P as Postgres

  B->>A: GET /api/auth/oidc/login
  A->>A: make state, nonce, PKCE verifier, keep in memory 10 min
  A-->>B: 302 to provider authorize URL
  B->>O: sign in at the provider
  O-->>B: 302 to /api/auth/oidc/callback with code and state
  B->>A: GET /api/auth/oidc/callback
  A->>O: exchange code with PKCE verifier
  A->>O: verify ID token against JWKS
  alt email not verified, not invited, account limit, or any failure
    A-->>B: 302 to /#signin-error=code
  else ok
    A->>P: find adult by email, or create by group rules
    A->>P: sessions.Create
    A-->>B: 302 to /, Set-Cookie homepad_session
  end
```

The pending login state lives in memory, so it does not survive an API restart. An existing adult with a matching verified email always signs in. A new identity needs the admin group, the member group, or open sign-up. The error codes are `email_unverified`, `not_invited`, `account_limit`, `sso_failed` and `too_many`.

Sources: `api/internal/api/oidc.go` (`handleOIDCLogin`, `handleOIDCCallback`, `identify`, `resolveOIDCUser`, `signinError`), `api/internal/oidc/oidc.go` (`AuthCodeURL`, `Exchange`, `Pending`), `api/internal/oidc/verify.go` (`VerifyIDToken`), `src/app/AuthForm.tsx` (`handlePocketId`), `src/app/App.tsx` (`readSsoError`).

## 5. Dashboard load and status polling

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser SPA
  participant A as API
  participant P as Postgres
  participant G as Gatus

  Note over A,G: background, every 30s: Poller.Run, GET /api/v1/endpoints/statuses
  A->>G: poll
  G-->>A: endpoint results
  Note over A: snapshot kept in memory
  B->>A: GET /api/me
  A-->>B: user, or 401 (the web app's me() turns it into null and shows sign-in)
  B->>A: GET /api/services
  A->>P: session, user, visible ids, catalog in layout order
  A->>P: favorites, icon flags
  A->>A: merge status from the snapshot, add widget view for adults
  A-->>B: services with status, favorite, widget
  loop every 60s, 20s for a kid, and when the tab becomes visible
    B->>A: GET /api/services
    A-->>B: merge into the grid, push alert on a status change
  end
```

How it works:

- `GET /api/services` never calls Gatus. It reads the in-memory snapshot, so Gatus being down cannot cause a 5xx.
- A tile with no `gatus_key` reads `NOT_MONITORED`. A key with no result reads `UNKNOWN`.
- A kid sees only allow-listed apps, and gets no widget data.
- The SPA's `ServicesProvider` owns the one poll shared by the grid and the status bar.

Sources: `src/app/App.tsx` (`me()`, `ServicesProvider`), `src/services.tsx` (`POLL_MS`, `KID_POLL_MS`, `load`, `mergeStatuses`), `src/api.ts` (`servicesWithStatus`), `api/internal/api/services.go` (`handleListServices`, `visibleCatalog`, `statusFor`), `api/internal/gatus/poller.go` (`Run`, `poll`, `Snapshot`).

## 6. Write flow: favorite and tile order

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser SPA
  participant A as API
  participant P as Postgres

  B->>B: update the grid at once, announce the change
  B->>A: POST or DELETE /api/favorites/id
  A->>P: session, user
  A->>A: serviceVisible: kid allow-list check
  A->>P: AddFavorite or RemoveFavorite
  alt saved
    A-->>B: 204
  else unknown or off-list app
    A-->>B: 404 no such service
    B->>B: roll the favorite back, show an error toast
  else network or server error
    B->>B: roll back, show an error toast
  end
```

Dragging a tile works the same way: the SPA reorders at once, sends `PUT /api/layout` with `{order: [ids]}`, and restores the old order with a toast if the save fails. `PUT /api/layout` is adults only. A kid may favorite only its allowed apps.

Catalog edits (create, update, delete an app, section or icon) are admin-only and act on the shared catalog.

Sources: `src/grid/AppGrid.tsx` (`onToggleFavorite`, `onTileDragEnd`), `src/api.ts` (`setFavorite`, `setLayout`, `boolRequest`), `api/internal/api/favorites.go` (`handleAddFavorite`, `handleRemoveFavorite`, `handleUpdateLayout`), `api/internal/api/kids.go` (`serviceVisible`).

## 7. Backup export and restore

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser SPA
  participant A as API
  participant P as Postgres

  B->>A: GET /api/admin/export?people=true
  A->>P: requireAdmin, LoadTransferState
  A-->>B: backup JSON as an attachment, Cache-Control no-store

  B->>A: POST /api/admin/restore/preview?mode=merge
  A->>A: read body up to 16 MB, DecodeBackup
  A->>P: LoadTransferState, read only
  A-->>B: Plan with planHash, nothing written

  B->>A: POST /api/admin/restore?mode=merge&plan=hash
  A->>P: begin transaction, take advisory locks
  A->>P: LoadState, re-plan
  alt hash differs
    A-->>B: 409 with the fresh Plan
  else same
    A->>P: Apply plan, commit
    A-->>B: 200 Result
  end
```

The Homepage import is the same shape: `POST /api/admin/import/homepage/preview` then `POST /api/admin/import/homepage?plan=hash`, with `{services, bookmarks, settings}` as the body. Any error inside the transaction rolls back, so an apply writes everything or nothing. After a restore the live config is reloaded so a restored "Slow" threshold applies.

Sources: `api/internal/api/transfer.go` (`handleExport`, `restore`, `importHomepage`, `previewOrApply`), `api/internal/storage/transfer.go` (`InTransferTx`, `LoadState`), `api/internal/transfer/` (`BuildFile`, `DecodeBackup`, `PlanRestore`, `PlanImport`, `Apply`), `src/library/backup/transferApi.ts` (`downloadBackup`, `previewRestore`, `applyRestore`).

## 8. Error and fallback paths

```mermaid
flowchart TD
  subgraph Status["Status source"]
    S1["Scheduled poll fails"] --> S2["Empty snapshot published<br/>keyed tiles read UNKNOWN, no 5xx"]
    S3["Retry now: POST /api/status/refresh fails"] --> S4["503 with old as_of<br/>last good snapshot stays"]
  end
  subgraph Session["Session"]
    T1["Poll gets 401"] --> T2["Polling stops<br/>SPA shows sign-in screen"]
    T3["Poll gets another non-200"] --> T4["Keep the old data, try next tick"]
  end
  subgraph Writes["Optimistic writes"]
    W1["Favorite, layout or rename save fails"] --> W2["Roll back the screen, error toast"]
  end
  subgraph Boot["Boot and health"]
    H1["Bad config or migration"] --> H2["API logs and exits<br/>nothing half-applied"]
    H3["GET /health, database down"] --> H4["503 database unreachable"]
  end
  subgraph Auth["Sign-in"]
    A1["GET /api/auth/config fails"] --> A2["SPA assumes sign-up closed<br/>and SSO button hidden"]
    A3["OIDC callback fails"] --> A4["302 to /#signin-error=code"]
  end
```

How it works:

- A scheduled poll swallows transport errors and publishes an empty snapshot. A manual refresh does not replace the last good snapshot.
- A 401 on a poll stops polling, for a signed-out kid device or a removed adult.
- A migration that fails records nothing, so the next boot tries again. `HOMEPAD_MAX_ACCOUNTS`, `HOMEPAD_TRUSTED_PROXIES` and `HOMEPAD_DEMO` junk stop the API at boot.

Sources: `api/internal/gatus/poller.go` (`poll`, `PollNow`), `api/internal/api/services.go` (`handleStatusRefresh`), `src/services.tsx` (`load`), `src/app/App.tsx` (`onUnauthorized`), `src/grid/AppGrid.tsx` (`onToggleFavorite`), `src/api.ts` (`authConfig`, `request`), `api/cmd/homepad-api/main.go`, `api/internal/api/server.go` (`handleHealth`), `api/internal/api/oidc.go` (`signinError`).

Last updated: 2026-12-09
