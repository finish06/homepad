# API reference

Every route the Go API registers, listed from `api/internal/api/server.go`. It is a manifest, not a schema: request and response bodies are in the handlers and the specs in `specs/`. The long-form contract notes are in `api/README.md`.

## How access works

Every route is registered with a class in `router.handle` (`api/internal/api/server.go`). The class sets the access rule:

- **None** (`public`): no session needed. Sign-in routes are rate limited (see below). Signing out is here too: it clears the cookie with or without a session.
- **Session, any role (kids too)** (`catalog-free`): needs a live session. Kids may call it.
- **Session; a kid sees only allow-listed apps** (`kid-filtered`): the handler filters through `storage.VisibleServiceIDs`. An app off the list is a 404.
- **Session, adults only (kid gets 403)** (`kid-forbidden`): `requireNotKid` answers 403 to a kid before the handler runs.
- **Admin** (`admin-only`): `requireNotKid` first, then `requireAdmin` in the handler: 401 without a session, 403 for a non-admin.
- **Admin (writes the shared catalog)** (`catalog-write`): the same as Admin. The catalog has no owner, so every admin edits the same list.

The class name in brackets is the one `router.handle` uses. `api/internal/api/docs_reference_test.go` reads this list and checks every row below against the code: its Access text, its Handler, and its demo-mode note.

Routes marked "off in demo mode" answer 403 when `HOMEPAD_DEMO` is on. Five account routes stay on but refuse to change the demo account itself; their rows say so. All responses carry `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'` (`refuseFraming`). Roles on the wire are `admin`, `member` and `kid`; `user` is a deprecated input alias for `member` (`api/internal/api/roles.go`).

Total: 76 routes.

## Health and probes

| Method and path | Access | Handler | What it does |
|---|---|---|---|
| `GET /health` | None | `server.go`: `handleHealth` | Readiness: pings the database. 200 {status: ok} or 503. |
| `GET /live` | None | `server.go`: `handleLive` | Liveness: always 200 "ok". Also answers in no-store scaffold mode. |

## Sign-in and your account

| Method and path | Access | Handler | What it does |
|---|---|---|---|
| `POST /api/register` | None | `auth.go`: `handleRegister` | Create the first admin, or an adult when sign-up is open. Per-client limit plus process ceiling. |
| `POST /api/login` | None | `auth.go`: `handleLogin` | Password sign-in. Sets the session cookie. Per-client limit, process ceiling, per-email lock after repeated failures. |
| `POST /api/logout` | None | `auth.go`: `handleLogout` | Destroy the session row, if there is one, and clear the cookie. Answers 204 with or without a session; 500 if the delete fails. |
| `GET /api/me` | Session, any role (kids too) | `auth.go`: `handleMe` | Return the signed-in user. |
| `PATCH /api/me` | Session, any role (kids too) | `auth.go`: `handlePatchMe` | Update your own preferences (theme, density, uptime display, hidden widgets). A kid may change only the theme. |
| `POST /api/invites/lookup` | None | `invites.go`: `handleLookupInvite` | Check an invite token. Per-client limit plus lookup ceiling. |
| `POST /api/invites/accept` | None | `invites.go`: `handleAcceptInvite` | Accept an invite: create the account and sign in. Per-client limit plus process ceiling. |
| `POST /api/password-resets/lookup` | None | `password.go`: `handleLookupReset` | Check a reset token. Per-client limit plus lookup ceiling. |
| `POST /api/password-resets/accept` | None | `password.go`: `handleAcceptReset` | Set a new password from a reset link and sign in. Per-client limit plus process ceiling. Refused (403) for a demo-account link in demo mode. |
| `POST /api/me/password` | Session, adults only (kid gets 403) | `password.go`: `handleChangePassword` | Change your own password. Refused (403) for the demo account in demo mode. |
| `GET /api/auth/config` | None | `oidc.go`: `handleOIDCConfig` | Sign-in screen config: oidcEnabled, registration mode, setupNeeded. |
| `GET /api/auth/oidc/login` | None | `oidc.go`: `handleOIDCLogin` | Start OIDC (code + PKCE) and redirect to the provider. 404 while single sign-on is off. |
| `GET /api/auth/oidc/callback` | None | `oidc.go`: `handleOIDCCallback` | Finish OIDC, start a session, redirect to /. Failures redirect to /#signin-error=code. 404 while off, except an admin test sign-in. |

## Catalog: apps, sections, icons, favorites, layout, status

| Method and path | Access | Handler | What it does |
|---|---|---|---|
| `GET /api/me/collapsed-categories` | Session; a kid sees only allow-listed apps | `collapse.go`: `handleGetCollapsedCategories` | List the section ids you have folded. |
| `PUT /api/me/collapsed-categories` | Session, adults only (kid gets 403) | `collapse.go`: `handleSetCollapsedCategories` | Replace your set of folded sections. |
| `GET /api/services` | Session; a kid sees only allow-listed apps | `services.go`: `handleListServices` | The catalog with live status, favorite flag, icon flags and widget data, in your layout order. |
| `POST /api/services` | Admin (writes the shared catalog) | `services.go`: `handleCreateService` | Add an app to the catalog. |
| `PATCH /api/services/{id}` | Admin (writes the shared catalog) | `services.go`: `handleUpdateService` | Edit an app. |
| `DELETE /api/services/{id}` | Admin (writes the shared catalog) | `services.go`: `handleDeleteService` | Remove an app. |
| `GET /api/categories` | Session; a kid sees only allow-listed apps | `categories.go`: `handleListCategories` | List sections (boxes). |
| `POST /api/categories` | Admin (writes the shared catalog) | `categories.go`: `handleCreateCategory` | Add a section. |
| `PUT /api/categories/order` | Admin (writes the shared catalog) | `categories.go`: `handleSetCategoryOrder` | Set section order. |
| `PATCH /api/categories/{id}` | Admin (writes the shared catalog) | `categories.go`: `handleUpdateCategory` | Rename a section or change its width setting. |
| `DELETE /api/categories/{id}` | Admin (writes the shared catalog) | `categories.go`: `handleDeleteCategory` | Remove a section. |
| `GET /api/services/{id}/icon/{variant}` | Session; a kid sees only allow-listed apps | `icons.go`: `handleGetIcon` | Serve an app icon variant (light or dark). |
| `PUT /api/services/{id}/icon/{variant}` | Admin (writes the shared catalog) | `icons.go`: `handlePutIcon` | Upload an icon variant (PNG body, max 256 KB). |
| `DELETE /api/services/{id}/icon/{variant}` | Admin (writes the shared catalog) | `icons.go`: `handleDeleteIcon` | Remove an icon variant. |
| `POST /api/services/{id}/fetch-icon` | Admin (writes the shared catalog) | `icons.go`: `handleFetchIcon` | Fetch an icon server-side from the app address through the guarded outbound client. |
| `POST /api/favorites/{id}` | Session; a kid sees only allow-listed apps | `favorites.go`: `handleAddFavorite` | Mark an app as your favorite. Idempotent, 204. |
| `DELETE /api/favorites/{id}` | Session; a kid sees only allow-listed apps | `favorites.go`: `handleRemoveFavorite` | Unmark a favorite, 204. |
| `PUT /api/layout` | Session, adults only (kid gets 403) | `favorites.go`: `handleUpdateLayout` | Save your tile order. Body {order: [ids]}, 204. |
| `GET /api/status` | Session; a kid sees only allow-listed apps | `services.go`: `handleStatus` | Status map from the in-memory Gatus snapshot, with as_of. A kid gets only allowed apps. |
| `POST /api/status/refresh` | Session, adults only (kid gets 403) | `services.go`: `handleStatusRefresh` | Re-poll Gatus now. 200 {as_of}, or 503 {error, as_of} when Gatus is unreachable. |

## App Library

| Method and path | Access | Handler | What it does |
|---|---|---|---|
| `GET /api/library` | Session, adults only (kid gets 403) | `library.go`: `handleListLibrary` | List the App Library with a flag for offers already in the catalog. |
| `POST /api/library` | Admin | `library.go`: `handleCreateLibraryApp` | Add an App Library offer. |
| `PUT /api/library/order` | Admin | `library.go`: `handleSetLibraryOrder` | Set App Library order. |
| `PATCH /api/library/{id}` | Admin | `library.go`: `handleUpdateLibraryApp` | Edit an offer. |
| `DELETE /api/library/{id}` | Admin | `library.go`: `handleDeleteLibraryApp` | Delete an offer. |
| `POST /api/library/{id}/add` | Admin (writes the shared catalog) | `library.go`: `handleAddFromLibrary` | Copy an offer into the catalog. |

## Widgets

| Method and path | Access | Handler | What it does |
|---|---|---|---|
| `GET /api/widgets/info` | Session, any role (kids too) | `widgets.go`: `handleWidgetsInfo` | Clock, weather, health and web-search info for the top strip. |
| `GET /api/admin/widgets/kinds` | Admin | `widgets.go`: `handleWidgetKinds` | List widget kinds and whether a secret key is set. |
| `GET /api/services/{id}/widget` | Admin | `widgets.go`: `handleGetWidget` | Read an app's widget config. The key is never returned. |
| `PUT /api/services/{id}/widget` | Admin | `widgets.go`: `handlePutWidget` | Save an app's widget config. |
| `DELETE /api/services/{id}/widget` | Admin | `widgets.go`: `handleDeleteWidget` | Remove an app's widget. |
| `POST /api/services/{id}/widget/test` | Admin | `widgets.go`: `handleTestWidget` | Try unsaved widget values against the target. |
| `GET /api/admin/geocode` | Admin | `widgets.go`: `handleGeocode` | Place search for the weather widget. |

## System and server settings

| Method and path | Access | Handler | What it does |
|---|---|---|---|
| `GET /api/system/config` | None | `system.go`: `handleSystemConfig` | Public system settings the UI needs before sign-in. |
| `PATCH /api/admin/settings` | Admin | `system.go`: `handlePatchSystemSettings` | Change global system settings (partial patch). |
| `GET /api/admin/env-config` | Admin | `env_config.go`: `handleAdminEnvConfig` | Read-only view of allowlisted env vars. Deprecated. Off in demo mode. |
| `GET /api/admin/server-settings` | Admin | `server_settings_handlers.go`: `handleGetServerSettings` | Read server settings with their source (UI, env, default). Off in demo mode. |
| `PATCH /api/admin/server-settings` | Admin | `server_settings_handlers.go`: `handlePatchServerSettings` | Save server settings. Off in demo mode. |
| `DELETE /api/admin/server-settings/{key}` | Admin | `server_settings_handlers.go`: `handleResetServerSetting` | Remove a saved server setting. Off in demo mode. |
| `POST /api/admin/server-settings/oidc/test` | Admin | `server_settings_oidc.go`: `handleStartOIDCTest` | Start a test single sign-on with unsaved values. Off in demo mode. |
| `GET /api/admin/server-settings/oidc/test/{id}` | Admin | `server_settings_oidc.go`: `handleOIDCTestStatus` | Poll a test single sign-on. Off in demo mode. |

## Accounts, invites and reset links (admin)

| Method and path | Access | Handler | What it does |
|---|---|---|---|
| `GET /api/admin/accounts` | Admin | `admin_accounts.go`: `handleListAccounts` | List accounts for the Accounts panel. |
| `POST /api/admin/kids` | Admin | `admin_accounts.go`: `handleCreateKid` | Create a kid account (name and color). |
| `PATCH /api/admin/kids/{id}` | Admin | `admin_accounts.go`: `handleUpdateKid` | Rename a kid or change the color. |
| `DELETE /api/admin/kids/{id}` | Admin | `admin_accounts.go`: `handleDeleteKid` | Delete a kid and its sessions, favorites and allow-list. |
| `GET /api/admin/kids/{id}/services` | Admin | `admin_accounts.go`: `handleGetKidServices` | Read a kid's allow-list. |
| `PUT /api/admin/kids/{id}/services` | Admin | `admin_accounts.go`: `handleSetKidServices` | Replace a kid's allow-list. |
| `GET /api/admin/kids/{id}/sessions` | Admin | `admin_accounts.go`: `handleListKidSessions` | List a kid's signed-in devices. |
| `DELETE /api/admin/kids/{id}/sessions/{sid}` | Admin | `admin_accounts.go`: `handleRevokeKidSession` | Sign a kid device out. |
| `POST /api/admin/kids/{id}/sign-in-here` | Admin | `admin_accounts.go`: `handleSignInHere` | End the admin session and sign this device in as the kid. |
| `PATCH /api/admin/accounts/{id}` | Admin | `adults.go`: `handlePatchAdult` | Change an adult's role. Refused (403) for the demo account in demo mode. |
| `DELETE /api/admin/accounts/{id}` | Admin | `adults.go`: `handleRemoveAdult` | Remove an adult. Refused (403) for the demo account in demo mode. |
| `POST /api/admin/invites` | Admin | `invites.go`: `handleCreateInvite` | Make an invite link (token returned once). |
| `GET /api/admin/invites` | Admin | `invites.go`: `handleListInvites` | List pending invites. |
| `DELETE /api/admin/invites/{id}` | Admin | `invites.go`: `handleRevokeInvite` | Revoke a pending invite. |
| `POST /api/admin/accounts/{id}/reset-link` | Admin | `password.go`: `handleCreateResetLink` | Make a one-time password reset link for an adult. Refused (403) for the demo account in demo mode. |

## Backup, restore and import (admin)

| Method and path | Access | Handler | What it does |
|---|---|---|---|
| `GET /api/admin/export` | Admin | `transfer.go`: `handleExport` | Download the backup file (JSON). Query `people=true\|false`. |
| `POST /api/admin/restore/preview` | Admin | `transfer.go`: `handleRestorePreview` | Plan a restore from a backup body. Writes nothing. Query mode. |
| `POST /api/admin/restore` | Admin | `transfer.go`: `handleRestore` | Apply a restore. Query mode and plan hash. 409 with a fresh plan if the plan changed. |
| `POST /api/admin/import/homepage/preview` | Admin | `transfer.go`: `handleImportPreview` | Plan an import of Homepage files. Writes nothing. |
| `POST /api/admin/import/homepage` | Admin | `transfer.go`: `handleImport` | Apply a Homepage import. Query plan hash. 409 with a fresh plan if the plan changed. |

## Sign-in limits

Per client, in memory, per process (`api/internal/api/ratelimit.go`, defaults in `Limits.withDefaults`):

| Route | Per client | Also |
|---|---|---|
| `POST /api/login` | 10 a minute, burst 10 | Process ceiling shared with register and the two accept routes: 120 a minute, burst 20. Ten failures for one email lock it. |
| `POST /api/register` | 5 a minute, burst 5 | Process ceiling |
| `POST /api/invites/lookup`, `POST /api/invites/accept` | 30 a minute, burst 10, one bucket | Accept spends the process ceiling. Lookup spends a lookup ceiling (600 a minute, burst 60). |
| `POST /api/password-resets/lookup`, `POST /api/password-resets/accept` | 30 a minute, burst 10, one bucket | Same ceilings as invites |
| `GET /api/auth/oidc/login` | 20 a minute, burst 10 | Over the limit it redirects to `/#signin-error=too_many` |

Over a limit the API answers 429 with `Retry-After`. In demo mode the demo login skips the per-client bucket.

## Not HTTP routes

- `homepad-api reset-link <email>` (`api/cmd/homepad-api/main.go`: `runResetLink`): prints a one-time reset path for an adult and exits. It does not start the server.

Last updated: 2026-12-19
