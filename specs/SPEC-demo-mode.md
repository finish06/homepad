# Spec: Demo mode (`HOMEPAD_DEMO`)

**Spec ID:** SPEC-demo-mode
**Version:** 0.1.0
**Created:** 2026-11-28
**Author:** Claude (from #783, which records Caleb's decision of 2026-11-28: "build a demo mode first, then upgrade demo.gethomepad.dev from 17.0.0 to 18.8 or later on the standard image")
**Status:** Draft. The #783 bullets are AC-001 to AC-012, AC-019 and AC-021. The rest come from the security check in §2 and wait on the §12 answers.
**Repo:** `Code/homepad` (web app at the root and the API in `api/`)
**Issues:** #783
**Target version:** 18.9.0 (minor: new env settings, off by default, no migration, no new route)
**Milestone:** none yet

---

## 1. Overview

The public demo, demo.gethomepad.dev, runs 17.0.0 on a fork of the API: the `demo-seed` branch of the archived `Code/homepad-api` repo. The standard 18.8 image can't replace it today, for three reasons (#783):

1. **No boot seed.** The demo database is an `emptyDir`. When its `users` table is empty, the fork makes the shared login and a 52-app board. Stock 18.8 has no such step, so after the first database restart the demo has no login and no board.
2. **Lockout.** 18.x locks an email for 15 minutes after 10 wrong passwords. The demo login is one published email, so any visitor can lock everyone out.
3. **Per-IP limit.** The sign-in limit is per client address. Pangolin hides visitors' addresses, so every demo visitor shares one bucket.

This spec adds a demo mode to the standard API, behind `HOMEPAD_DEMO=true`:

1. **Seed.** On boot, if there are no users, make the demo login as admin and the fork's board: 12 sections and 52 apps with icons, from the fork's `homepad_demo_board.json`, brought in as it is.
2. **Sign-in.** The demo account skips the wrong-password lock and the per-IP limit. Every other account keeps both.
3. **Guards.** Every visitor is the admin of a public site that runs inside the homelab. Demo mode turns off the few admin actions that would let one visitor lock the others out, or let a visitor see or reach the homelab (§4.4, §4.5).
4. **One log line** at boot says demo mode is on.

With `HOMEPAD_DEMO` unset, nothing changes. The demo then runs the same web and API images as prod, with the env var set.

## 2. Checked against the code

Checked at `363861e` (gitea/main, 18.8.0, 2026-11-28). The fork was read at `51211c3` (`demo-seed`, 2026-10-30).

| Claim | What the code says |
|---|---|
| The lock is per email, 10 in 15 minutes | True. `loginFailPolicy` (`api/internal/api/ratelimit.go:264`): 10 failures in 15 minutes lock for 15 minutes. The key is the trimmed, lower-cased email, hashed (`loginFailKey`, `ratelimit.go:410`). `handleLogin` checks the lock before the password, so a locked email gets 429 even with the right password (`api/internal/api/auth.go:196-232`). It is in memory, per process. |
| The per-IP limit runs before the handler | True. `POST /api/login` is `s.limited(..., s.loginLimit, s.handleLogin)` (`api/internal/api/server.go:315`). `limited` is `perClient` (one bucket per `clientAddr`, 10 a minute, burst 10) and then the process ceiling (120 a minute, burst 20) (`ratelimit.go:435-476`, `DefaultLimits`). The bucket is spent before the body is read, so exempting one account means reading the email first (§4.3). |
| Env settings are read in `main` and passed in `Deps` | True. `HOMEPAD_MAX_ACCOUNTS` and `HOMEPAD_TRUSTED_PROXIES` are parsed in `api/cmd/homepad-api/main.go:103-140`, and junk stops the API ("a cap that silently switched off would leave the public demo open"). Flags use `truthyFlag` (`api/internal/api/live_config.go:464`: `1/true/yes/on`, `""/0/false/no/off`, else unrecognized). 18.1.0 added `HOMEPAD_SETTINGS_FROM_ENV_ONLY` this way, and documented it in `api/README.md` (server settings), `README.md` ("Running it for real"), a commented line in `.env.example`, `CHANGELOG.md`, and the site's settings page (getHomepad `src/settingsData.js`, `where: "env"`). |
| The library seed is safe on a public site | True. `SeedLibraryIfEmpty` (`api/internal/storage/seed.go:37`) fills the App Library from `seed/homepad_seed.json` when `library_apps` is empty, under the migrate lock, after migrations (`main.go:62`). `TestLibrarySeedIsPublicCatalog` (`seed_public_test.go:15`) holds it to public `https` project URLs: no IPs, private suffixes or the maintainer's domain. Demo mode doesn't touch it. |
| The first adult becomes admin | True. `RegisterUser` (`api/internal/storage/accounts.go:109`) makes the first adult admin in every mode, under the account lock (`accountsLockKey`, `withAccountLock`, `accounts.go:36`). `insertUser` (`accounts.go:87`) is the one adult insert and supplies `show_uptime_display`. On an empty install, `GET /api/auth/config` says `setupNeeded` and the web shows "Create account". **Without a seed, the first visitor to an empty demo becomes its admin.** |
| The fork's seed won't run on 18.x as written | True. `SeedDemoIfNoUsers` (fork `internal/storage/seed_demo.go`) writes its own `INSERT INTO users` (the one that broke on `0016`'s dropped default) and `categories.user_id` / `services.user_id`. Migration `0021` dropped both `user_id` columns: the catalog belongs to the household. It also takes the migrate lock, not the account lock. Its board file is 52 entries in 12 categories, all public `https` project sites with jsDelivr icons, slugs unique (sha256 `4bc90470…f8cf2ba`). Each tile gets `gatus_key = demo_<slug>`, which the demo's Gatus checks. |
| Backups don't touch passwords or roles | True. A restore never creates or deletes an adult and holds no passwords (`docs/backup-import.md`, "People are always merged"). Replace deletes the catalog, which is the same as deleting apps by hand. Nothing in a backup can lock the demo account out. |
| A visitor can lock others out today | True, three ways. (1) `POST /api/me/password` changes the shared password and ends every other session (`api/internal/api/password.go:240-300`). (2) An admin can make a reset link for any adult (`password.go:60`) and accept it. (3) A visitor can invite a second admin (invites are `admin` or `user`), and that admin can demote or remove the demo account: `lockedTarget` refuses only your own account (`api/internal/storage/adults.go:42`). Once removed, `users` is not empty, so nothing re-seeds. |
| A visitor can see the homelab's addresses | True. `GET /api/admin/env-config` returns `GATUS_BASE_URL` and `HOMEPAD_TRUSTED_PROXIES` from env (`api/internal/api/env_config.go:25-39`), and `GET /api/admin/server-settings` shows the same values. The demo's `GATUS_BASE_URL` is the internal Gatus (#783). |
| A visitor can make the server fetch private addresses | True, by design. The guarded client refuses link-local, metadata, unspecified and multicast addresses, but **allows private and loopback**, "where homelab apps live" (`IsBlockedIP`, `api/internal/widgets/client.go:210`). Widgets, widget test, fetch-icon, weather, OIDC discovery and the Gatus save-time check all use it. On the demo, that is any visitor probing the homelab network. |
| Server settings can be frozen | True. With `HOMEPAD_SETTINGS_FROM_ENV_ONLY`, PATCH is 409 `env_only`, but GET still shows values and DELETE still works (`api/internal/api/server_settings_handlers.go:351`). |
| A DB restart under a running API doesn't re-seed | True. Migrations and seeds run once, at boot (`main.go:44-66`). `GET /health` only pings (`server.go:448`). If the database pod restarts alone, the API keeps serving an empty database with no tables until the API restarts. |

## 3. Scope

### In scope

- `HOMEPAD_DEMO`, `HOMEPAD_DEMO_EMAIL` and `HOMEPAD_DEMO_PASSWORD`, read at boot.
- The boot seed: the demo login and the fork's board, ported to the household catalog.
- The sign-in exemptions for the demo account.
- The guards in §4.4 and §4.5.
- The boot log line and the demo-mode `/health` check.
- Docs: `api/README.md`, `CHANGELOG.md`.

### Not in scope

- Scheduled resets of the demo. That is the deploy's job (OQ-4).
- A demo banner, a pre-filled sign-in form, or hiding settings in the web app. The login stays published in `README.md` and on the site.
- Moving the demo's Gatus endpoint list (`deploy/demo/` on the fork) into this repo (OQ-7).
- The deploy itself: dumping the demo database, moving it to the standard images, retiring `demo-seed` (Joe, §11).
- The Health card's Gatus address on the demo (#783 "Related"); checked after the upgrade.
- Changing any limit, lock or guard for a normal install.

## 4. Design

### 4.1 Settings

| Env var | Default | Rule |
|---|---|---|
| `HOMEPAD_DEMO` | off | `truthyFlag` words. Any other value stops the API with `config: HOMEPAD_DEMO=… is not true or false` (OQ-1). |
| `HOMEPAD_DEMO_EMAIL` | `homepad@gethomepad.dev` | Read only when demo mode is on. Must pass the sign-in email check (`mail.ParseAddress`), else the API stops. |
| `HOMEPAD_DEMO_PASSWORD` | `homepad1` | Read only when demo mode is on. 8 to 72 bytes (the new-password rule and the bcrypt limit), else the API stops. Never logged. |

`api.DemoFromEnv(getenv) (Demo, error)` parses all three. `main` passes the result in `Deps.Demo`. The zero `Demo` is off, so tests and every existing caller get today's behaviour.

The demo account is the adult whose email matches `HOMEPAD_DEMO_EMAIL`, trimmed and case-folded, as `loginFailKey` does. It is found by email, not by id, so a database restored from a dump (§11) still has its demo account.

### 4.2 The seed

`storage.SeedDemoIfNoUsers(ctx, email, passwordHash) (DemoSeed, error)` runs after `SeedLibraryIfEmpty` and before the server listens. In one transaction under the account lock:

1. If `users` has any row, return "nothing done".
2. `insertUser(email, hash, "admin", "homepad")`. This is the same insert every adult uses, so a future column can't break the seed the way `0016` broke the fork's.
3. If `services` and `categories` are both empty: insert the 12 sections in the fork's order (`sort_index` 0–11). Then insert the 52 apps with name, URL, icon, description, section, `slug = demoSlug(name)` and `gatus_key = demo_<slug>`. Click action and the other columns take their defaults. If the catalog isn't empty, skip the board and say so in the log (OQ-3).

The board file is copied from the fork unchanged, to `api/internal/storage/seed/homepad_demo_board.json`, and embedded. The section order (`demoCategoryOrder`) and `demoSlug` come over too. Tiles sort by name within a section, as on the fork. The bcrypt hash is made in `main` (cost `bcrypt.DefaultCost`), so the store gets a hash, never a password.

A failed seed stops the API (`log.Fatalf`), as a failed library seed does. A demo with no login is worse than a demo that is visibly down.

### 4.3 Sign-in

Only `POST /api/login` changes.

- **Per-IP limit.** With demo mode on, login is wrapped by `demoLoginLimited` in place of `perClient`. It reads the body (at most 4 KiB, which is plenty for an email and a 72-byte password), puts it back for the handler, and skips the per-client bucket when the email is the demo account's. Every other email, and any body it can't read, spends the bucket as today. The process ceiling still applies to everyone (OQ-6).
- **Lock.** In `handleLogin`, when the email is the demo account's, skip the lock check and never record a failure. A wrong password is still a 401.
- **Other accounts.** No change. A visitor-made account on the demo is locked after 10 failures and shares the per-IP bucket, as today.

### 4.4 What a visitor can't do

With demo mode on, these answer **403** and write nothing. Plain routes send the text `This is turned off in the demo.`; the server-settings routes send their usual JSON error, `{"error":"demo","message":"This is turned off in the demo."}`. Each refusal logs one line with the route and the actor's id.

| Route | When | Why |
|---|---|---|
| `POST /api/me/password` | the signed-in account is the demo account | Changes the shared password and signs every other visitor out. |
| `POST /api/admin/accounts/{id}/reset-link` | the target is the demo account | A reset link is another way to change it. |
| `POST /api/password-resets/accept` | the link's account is the demo account | The same, for a link made before demo mode was on or by the `reset-link` command. |
| `PATCH /api/admin/accounts/{id}`, `DELETE /api/admin/accounts/{id}` | the target is the demo account | A visitor-invited second admin could demote or remove it. Removed, nothing re-seeds. |
| `GET`, `PATCH /api/admin/server-settings`, `DELETE /api/admin/server-settings/{key}`, both `…/oidc/test` routes | always | Reads show the homelab's addresses. Writes could open sign-up, lift the account cap, point SSO at a visitor's provider, or point Gatus anywhere. |
| `GET /api/admin/env-config` | always | Shows `GATUS_BASE_URL` and `HOMEPAD_TRUSTED_PROXIES`. |

Everything else stays an ordinary admin, because trying it is the point of the demo: editing the board and the App Library, invites and kids (within `HOMEPAD_MAX_ACCOUNTS`), backup, restore and import, Admin → Widgets and the other household settings, and your own preferences. What a visitor changes there lasts until the next reset (OQ-2, OQ-4).

The web app needs one change. Admin → System shows "Server settings are hidden in the demo." when the read answers 403 `demo`, in place of "Reload the page to try again." The other refusals already show the API's text.

### 4.5 Outbound addresses

With demo mode on, `main` builds two guarded clients:

- **The visitor client**, for every address a visitor can type: widgets and widget test, fetch-icon, weather and geocode, and OIDC. On top of today's guard it refuses private (10/8, 172.16/12, 192.168/16), loopback, carrier-grade NAT (100.64/10) and unique-local (fc00::/7) addresses. Like today's guard, it checks the resolved address, so a hostname that resolves to a private address is refused too.
- **The Gatus client**, with today's guard. Its address comes from env only (server settings are off, §4.4), so the operator set it, not a visitor.

This keeps fetch-icon working for the demo's public apps and stops the demo from being a way into the homelab network.

### 4.6 Boot log and health

At boot, with demo mode on, one line:

```
demo: on for homepad@gethomepad.dev (no sign-in lock or per-client limit for it; password changes, server settings and private outbound addresses are off)
```

When the seed runs, a second line, like the library seed's: `demo: seeded the demo login and the board (12 sections, 52 apps)`, or `demo: seeded the demo login; the catalog wasn't empty, so the board was skipped`.

With demo mode on, `GET /health` also looks up the demo account, and answers 503 `demo account missing` when it isn't there. If the database is wiped under a running API, the API's liveness probe then fails, the API restarts, and boot migrates and re-seeds (OQ-5). With demo mode off, `/health` is unchanged.

## 5. User stories

- **US-1.** As a visitor, I sign in with the published login and see the 52-app board with the health widget, even if someone before me typed the password wrong 50 times.
- **US-2.** As a visitor, I can edit apps, make a kid, invite someone and try a restore, like a real admin.
- **US-3.** As the next visitor, the login still works whatever the last visitor did.
- **US-4.** As Caleb, the demo runs the same images as prod, and a visitor can't read or reach anything in the homelab from it.
- **US-5.** As a self-hoster who never sets `HOMEPAD_DEMO`, nothing about my Homepad changes.

## 6. Behaviour by case

| Case | Demo off (unset) | Demo on |
|---|---|---|
| Boot, empty database | Migrations, library seed. `setupNeeded` is true; the first person to register is admin. | Migrations, library seed, demo login and board. `setupNeeded` is false. |
| Boot, users exist | No change. | No seed. Exemptions and guards apply to the account with the demo email. |
| Boot, no users but a catalog | No change. | Demo login only; the board is skipped, with a log line. |
| 11 wrong passwords for the demo email | Locked for 15 minutes. | Not locked; the right password works at once. |
| 11 wrong passwords for another email | Locked. | Locked. |
| 20 sign-ins a minute from one address, demo email | 429 after 10. | All reach the handler, within the process ceiling. |
| Change the demo password, or remove the demo account | Works. | 403. |
| Server settings, env-config | Work. | 403. |
| Widget or fetch-icon on a private address | Works. | Refused like a blocked address today. |
| Database wiped under a running API | `/health` 200 while the database answers. | `/health` 503, so the probe restarts the API. |

## 7. Acceptance criteria

### Settings

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-001 | `HOMEPAD_DEMO` takes the `truthyFlag` words. Unset, blank or false is off. Any other value stops the API with a `config:` error that names the variable (OQ-1). | Must |
| AC-002 | With demo mode on, `HOMEPAD_DEMO_EMAIL` defaults to `homepad@gethomepad.dev` and `HOMEPAD_DEMO_PASSWORD` to `homepad1`. A bad email, or a password under 8 or over 72 bytes, stops the API. With demo mode off, neither is read. The password never appears in a log line or a response. | Must |
| AC-003 | **Off by default.** With `HOMEPAD_DEMO` unset: an empty database is still empty after boot and `setupNeeded` is true; the published email is locked after 10 failures and shares the per-IP bucket; every route in §4.4 behaves as in 18.8.0; the outbound guard is today's; `/health` only pings; no `demo:` line is logged. | Must |

### Seed

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-004 | With demo mode on and no rows in `users`, boot makes one admin with the demo email, the demo password and display name "homepad", through `insertUser`, under the account lock, after migrations and the library seed, before the API listens. | Must |
| AC-005 | In the same transaction, when `services` and `categories` are both empty, boot makes the 12 sections in the fork's order and the 52 apps with their URLs, icons, descriptions and sections, `slug = demoSlug(name)` and `gatus_key = demo_<slug>`. When the catalog isn't empty, the login is made, the board is skipped, and the log says so. | Must |
| AC-006 | The seed is idempotent. Once any user exists it writes nothing. A second boot on the same database changes nothing. Two APIs booting at once on an empty database make exactly one demo account and one board. | Must |
| AC-007 | `api/internal/storage/seed/homepad_demo_board.json` is the fork's file unchanged (sha256 `4bc904708fd0dc5e8c7ff534738cbfe412ffdb147b5689e18ee1aaed3f8cf2ba`). A test with no database checks: 52 entries; 12 sections, each in `demoCategoryOrder`; unique slugs; every URL and icon `https` on a public host, by the rules of `TestLibrarySeedIsPublicCatalog`. | Must |
| AC-008 | After a boot on an empty database, signing in with the demo login returns an admin. `GET /api/services` returns the 52 apps in 12 sections, and the account's `hiddenWidgets` is empty, so the health widget shows. | Must |

### Sign-in

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-009 | With demo mode on, 20 wrong passwords for the demo email followed by the right one signs in (200). The demo email gets no lock entry. The match ignores case and surrounding spaces. | Must |
| AC-010 | With demo mode on, 30 sign-ins in one minute from one client address with the demo email all reach the handler; none is a per-client 429. They still spend the process ceiling. | Must |
| AC-011 | With demo mode on, other accounts keep both limits: another email is locked after 10 failures, and from one address the 11th sign-in in a minute is a 429. Demo-email sign-ins don't spend that address's bucket. | Must |
| AC-012 | Register, invite, reset and OIDC limits are unchanged in demo mode. | Must |

### Guards

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-013 | With demo mode on, the §4.4 account routes answer 403 `This is turned off in the demo.` for the demo account, and change nothing: the password hash, role, sessions and reset links are as before. The same routes work for any other adult. | Must |
| AC-014 | With demo mode on, every server-settings route and `GET /api/admin/env-config` answer 403 `demo`. No row is saved, no outbound request is made, and no env value is in the body. | Must |
| AC-015 | With demo mode on, a widget save or test, fetch-icon, weather or OIDC request to a private, loopback, carrier-grade NAT or unique-local address (by literal or by a name that resolves to one) is refused as a blocked address. A public address still works. The Gatus poller still reaches a private `GATUS_BASE_URL`. | Must |
| AC-016 | With demo mode on, the demo admin can still edit the catalog and App Library, invite (within the cap), make and sign in kids, back up, restore and import, and change household and own settings. A second admin made by invite can do the same, but not the AC-013 actions on the demo account. | Must |
| AC-017 | Admin → System shows "Server settings are hidden in the demo." when the read answers 403 `demo`. No other web change. | Should |

### Boot, health and release

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-018 | With demo mode on, `GET /health` answers 503 when the demo account doesn't exist or the database has no `users` table, and 200 otherwise. | Must |
| AC-019 | With demo mode on, boot logs exactly one `demo: on for <email> …` line (§4.6), plus one seed line when the seed runs. | Must |
| AC-020 | No new route: `routes_test.go` passes unchanged. No migration. | Must |
| AC-021 | It ships in 18.9.0 as part of the standard `homepad` and `homepad-api` images. There is no demo build. `api/README.md` and `CHANGELOG.md` describe the three variables. | Must |

## 8. Risks

- **The demo is a public admin account.** Anything an admin can show other people, a visitor can: rename apps, point tiles at bad sites, upload images as icons. Demo mode stops lockout and homelab access, not defacement. The scheduled reset (OQ-4) bounds how long it lasts. Any admin-input bug that leads to script on the page becomes public on the demo; the CSP (`script-src 'self'` plus one hash) is the main guard.
- **A flood can still slow sign-in.** The demo email skips the per-IP bucket, so one client can send sign-ins until the process ceiling (120 a minute) runs out, and everyone waits a few seconds. Under Pangolin this is no worse than today, where every visitor already shares one bucket.
- **A typo turns the demo into a stock install.** If `HOMEPAD_DEMO=ture` were read as off, an empty demo would let its first visitor register as admin. AC-001 stops the API instead.
- **Code that only runs on the demo.** The fork's seed broke on a schema change nobody ran it against. Here it uses `insertUser`, runs in `make test-db` on every PR, and AC-003 tests the off case.
- **Exemption by email.** If the demo email is changed after the database has users, the exemptions follow the new email, and the old account becomes ordinary. That is the intent.
- **The 4 KiB body peek.** Reading the login body before the bucket must not change what the handler sees. A test sends the same body with demo mode on and off.

## 9. Test plan

Each AC with code has a test that fails before its change. Database tests run under `make test-db`.

| AC | Test | Kind |
|---|---|---|
| AC-001, AC-002 | `api/internal/api/demo_config_test.go` (new): `DemoFromEnv` for unset, each true and false word, junk, a bad email, short and long passwords, defaults; the password in no error text. | Go, unit |
| AC-003 | `api/internal/api/demo_off_test.go` (new): with `Deps.Demo` zero, an empty store stays empty and `setupNeeded` is true; the published email locks after 10; the per-IP 429; every §4.4 route as in 18.8.0; a private-address widget test is not refused by the guard; `/health` 200 with no demo account. `api/cmd/homepad-api/main_test.go`: no `demo:` line with the var unset. | Go, DB |
| AC-004 to AC-006 | `api/internal/storage/seed_demo_test.go` (new): empty database → one admin, 12 sections, 52 apps with slugs and keys; second call writes nothing; non-empty catalog → login only; two goroutines at once → one account, one board; runs after a full `Migrate` on a fresh database, as the fork's crash test did. | Go, DB |
| AC-007 | `api/internal/storage/seed_demo_public_test.go` (new): the file's hash, counts, sections, slugs and the public-host rules. | Go, unit |
| AC-008 | `api/internal/api/demo_mode_test.go` (new): boot the server the way `main` does on a fresh database, sign in, `GET /api/services`, `GET /api/me`. | Go, DB |
| AC-009 to AC-012 | `api/internal/api/demo_signin_test.go` (new): the AC-009 and AC-010 counts with a fake clock; another email and the shared address for AC-011; register, invite and reset limits unchanged; the handler sees the same body with demo on and off. | Go, DB |
| AC-013, AC-016 | `demo_mode_test.go`: each account route against the demo account (403, nothing changed) and against another adult (works); a second admin by invite; the AC-016 list as smoke calls. | Go, DB |
| AC-014 | `demo_mode_test.go`: each server-settings route and env-config is 403 `demo`, nothing saved, no env value in the body, no outbound call (a test server that fails if hit). | Go, DB |
| AC-015 | `api/internal/widgets/client_test.go`: the visitor client refuses each range by literal and by a resolver that returns one, and allows a public address; today's client is unchanged. `demo_mode_test.go`: fetch-icon to a private address is refused; the Gatus poller's client still reaches an `httptest` server on loopback. | Go |
| AC-017 | `src/library/settings-server-settings.test.tsx`: a 403 `demo` read shows the demo line and no reload hint. | Unit |
| AC-018 | `demo_mode_test.go`: `/health` 200 with the account, 503 after it is deleted, 503 with the tables dropped. | Go, DB |
| AC-019 | `api/cmd/homepad-api/main_test.go`: the line once, with the email and without the password; the seed line once on an empty database and not on the second boot. | Go |
| AC-020 | `api/internal/api/routes_test.go` unchanged. | Go |
| AC-021 | Release checklist: the 18.9.0 images are the ones staging and prod run. | Manual |

Gates: from `api/`: `go vet ./...`, `make test-db`. At the root: `npm run lint`, `npx vitest run`.

## 10. File plan

| File | Change |
|---|---|
| `api/internal/api/demo.go` | New. `Demo`, `DemoFromEnv`, `isDemoEmail`, `demoLoginLimited`, the 403 helpers. |
| `api/internal/api/server.go` | `Deps.Demo`; login wrapped by `demoLoginLimited` when on; `/health` demo check. |
| `api/internal/api/auth.go` | `handleLogin` skips the lock for the demo email. |
| `api/internal/api/password.go` | Change-password, reset-link and reset-accept guards. |
| `api/internal/api/adults.go` | Patch and remove guards. |
| `api/internal/api/server_settings_handlers.go`, `env_config.go` | 403 `demo` when on. |
| `api/internal/storage/seed_demo.go` | New. `SeedDemoIfNoUsers`, `demoCategoryOrder`, `demoSlug`, ported to the household catalog and the account lock. |
| `api/internal/storage/seed/homepad_demo_board.json` | New, copied from the fork unchanged. |
| `api/internal/widgets/client.go` | A public-only option for the guard. |
| `api/cmd/homepad-api/main.go` | Parse the demo settings, hash the password, seed, log, build the two clients. |
| `src/library/SystemSettings.tsx`, `src/library/serverSettingsApi.ts` | The AC-017 line. |
| `api/README.md` | A "Demo mode" section: the three variables, what they change, that a household should never set them. |
| `CHANGELOG.md` | At release, not in this spec PR. |

## 11. After it ships (Joe)

From #783, plus what this spec adds:

1. Dump the demo database.
2. Move the demo to the 18.9.0 images, API first, with `HOMEPAD_DEMO=true`. Keep `HOMEPAD_REGISTRATION` at its default (`invite_only`) and `HOMEPAD_MAX_ACCOUNTS=12`, as now.
3. Point the API's liveness probe at `/health` (AC-018), and add the scheduled reset (OQ-4).
4. Verify `/version.json`, the demo login, the 52-app board with the widget row, and a database-pod restart that re-seeds. Check that Admin → System says the settings are hidden.
5. Retire the `demo-seed` branch.

## 12. Open questions

Each has a recommended answer. "Take all" accepts every one.

| # | Question | Recommended answer |
|---|---|---|
| OQ-1 | What does a junk `HOMEPAD_DEMO` value do? | **Stop the API**, as junk `HOMEPAD_MAX_ACCOUNTS` does. Read as off, a typo on the demo makes a stock install whose first visitor becomes admin. |
| OQ-2 | Which admin actions does demo mode turn off? | **Only those that lock others out or expose the homelab:** changing the demo password, reset links, role changes and removal aimed at the demo account, server settings, env-config, and private outbound addresses (§4.4, §4.5). Everything else stays on, because trying it is the point of the demo, and the reset undoes it. |
| OQ-3 | No users but a non-empty catalog at boot: seed the board? | **No. Make the login, skip the board, log it.** Section names and slugs are unique, so inserting into a catalog would fail and stop the API on every boot. |
| OQ-4 | How long can one visitor's changes last? | **Until a scheduled reset every 6 hours, done by the deploy** (a job that restarts the demo's database and API together). No reset code in the app. Today a reset happens only when a pod restarts. |
| OQ-5 | What re-seeds when only the database restarts? | **The API's liveness probe, on `/health`.** In demo mode `/health` fails when the demo account is missing (AC-018), so the API restarts and boot re-seeds. Without it, the API serves an empty database until someone restarts it. |
| OQ-6 | Does the demo account also skip the process-wide sign-in ceiling? | **No.** The ceiling bounds bcrypt CPU for the whole process. #783 asks for the lock and the per-IP limit only. |
| OQ-7 | Do the demo's Gatus checks come along? | **Keep the tile keys (`demo_<slug>`) so the existing checks keep working. Leave the endpoint list with the deploy**, and drop the fork's `TestDemoGatusConfigCoversBoard`. The list is deploy config, not app code. |
| OQ-8 | Where is demo mode documented? | **`api/README.md` and `CHANGELOG.md` only.** Not in `.env.example` and not on the site's settings page, since only the demo should set it. |

## 13. Sign-offs

| Role | Who | Status |
|------|-----|--------|
| Product | Caleb | Pending — §12 |
| Design | Kare | Not needed — one line of copy (AC-017) |
| Implementation | Claude | Not started |

## 14. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-11-28 | 0.1.0 | Claude | First draft from #783 and a check of `363861e` and the fork's `demo-seed` at `51211c3`. |
