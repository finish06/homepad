# Spec: Demo mode (`HOMEPAD_DEMO`)

**Spec ID:** SPEC-demo-mode
**Version:** 0.4.0
**Created:** 2026-11-28
**Author:** Claude (from #783, Gus's facts on how the demo runs, and Caleb's direction of 2026-11-28)
**Status:** Approved — 2026-11-28. Caleb: "Yes. Please. A spec focused on demo. Also, see how we have demo wired up to local Gatus results." He took every answer in §14, including at most one Cloud Run instance. **Shipped — 18.9.0 (2026-11-28, #792).** API in #787 (`73e1473`) and #788 (`285fda6`), web image in #786 (`a30ccfc`). See §14a for where the build differs from this text. **Close-out — 18.13.1 (2026-12-01):** the live demo was checked against §13 on 18.9.0 (§14b). Caleb asked for #783 to be closed in 18.13.1. The demo moves to 18.13.1, and the follow-ups are tracked on #783.
**Repo:** `Code/homepad` (web app at the root, the API in `api/`)
**Issues:** #783
**Target version:** 18.9.0 (minor: new env settings, off by default, no migration, no new route)
**Milestone:** none

---

## 1. Overview

The public demo, demo.gethomepad.dev, runs 17.0.0 on a fork of the API: the `demo-seed` branch of the archived `Code/homepad-api` repo. It runs on Google Cloud Run, which Gus manages. The standard 18.x images can't replace it yet:

1. **No boot seed.** The demo's database starts empty on every cold start (§2). The fork then makes the shared login and a 52-app board. Stock 18.x has no such step, so its first visitor would be asked to create the admin account.
2. **Lockout.** 18.x locks an email for 15 minutes after 10 wrong passwords. The demo login is one published email, so any visitor can lock everyone out. 17.0 has no lockout, which is why the demo works today.
3. **Per-IP limit.** The sign-in limit is per client address. On Cloud Run the visitor's address is in `X-Forwarded-For`, but only if `HOMEPAD_TRUSTED_PROXIES` matches Cloud Run's chain (§6.3). Unset, every visitor shares one bucket.
4. **The web image.** The standard web image doesn't route `/api`. On Cloud Run nothing else does, so Gus builds his own nginx variant (§6.8).

This spec adds a demo mode to the standard API, behind `HOMEPAD_DEMO=true`, and one small option to the standard web image:

1. **Seed.** On boot, if there are no users, make the demo login as admin and the fork's board: 12 sections and 52 apps with icons.
2. **Sign-in.** The demo account skips the wrong-password lock and the per-IP limit. Every other account keeps both.
3. **Guards.** Every visitor is the admin of a public site. Demo mode turns off the few admin actions that would let one visitor lock out the others, see the server's settings, or make the server fetch private addresses (§6.4, §6.5).
4. **Reset.** Every 6 hours, the API wipes its database and seeds it again (§6.6).
5. **Web image.** `HOMEPAD_API_UPSTREAM` makes the web container proxy `/api` itself (§6.8), so Cloud Run can run the standard web image.

With `HOMEPAD_DEMO` and `HOMEPAD_API_UPSTREAM` unset, nothing changes.

## 2. How the demo runs

From Gus's read-only check on 2026-11-28 (#783, comment 2; sources: `gcloud` describes, his terraform, Cloud Logging, the deployed source). The k3s `homepad-demo` namespace that #783's body described is a July leftover that nothing routes to (#783, comment 1).

| Fact | What it means for this spec |
|---|---|
| Cloud Run service `gethomepad-demo`, us-central1. Min 0, max 2 instances. CPU only while serving a request. | A timer in the API only fires while the instance has CPU. That's fine for a 6-hour reset (§6.6). |
| One instance runs three containers: web (a Cloud Run nginx variant on 8080), api (the fork at `51211c3`) and a postgres sidecar on `127.0.0.1` with no volume. | Each instance has its own database. The web container is the only one that takes traffic, and it reaches the API on localhost. |
| Every cold start is a fresh database: 84 starts and 84 reseeds in 7 days, about 12 a day. | The seed runs on almost every visit after a quiet spell. It must be fast and must never fail on a new column. |
| Max 2 and no session affinity: two warm instances hold two different databases (seen 11-21 and 11-27). A wipe signs everyone out. | **Max instances = 1** (§13). |
| A Cloud Run domain mapping, through Google's front end. No load balancer, no Cloud Armor. | The client address is the last entry Cloud Run adds to `X-Forwarded-For`. nginx then adds its own peer (§6.3). |
| No reset is scheduled; Cloud Scheduler is disabled. Gus recommends an in-process 6-hour timer. | §6.6. A Scheduler call would reach one instance and need auth. |
| Startup probes are TCP only. No liveness probe. `/health` is 200 whenever the database answers, even when it's empty. | A liveness probe can't reseed, so this spec has none (§14, D-5). |
| The demo can't reach the homelab (no VPC connector, VPN or NAT). `GATUS_BASE_URL` points at a public Firebase snapshot. | §3. The public-only outbound guard costs the demo nothing (§6.5). |
| Images are built by hand with Cloud Build from Gus's checkouts, tagged `:demo` in Artifact Registry, and deployed with terraform. Gus's Gitea token can't read `Code/homepad`. | §6.9, §13. Gus reads this spec on the public GitHub mirror. |
| No budget alert or cost cap. Last 30 days about $0, inside the free tier. | Not in this spec. A budget alert is Caleb's call (§13). |

## 3. Status data

Checked 2026-11-28: the live snapshot, `apps/demo-status/` and `infra/gatus/03-regenerator.yaml` in `Code/homelab`, and `cmd/demo-status-snapshot` and `deploy/demo/` on the fork.

**Who publishes it.** The homelab Gatus runs one check per demo tile: 51 public project URLs in group `demo`, every 5 minutes, up when the site answers below 500. A homelab CronJob, `demo-status-snapshot`, runs every 5 minutes. Its first step is the fork's `cmd/demo-status-snapshot`, built from the fork's `demo/sync-main` branch. It reads the homelab Gatus and keeps only endpoints whose key starts with `demo_`. Its second step uploads that copy to the Firebase Hosting site `gethomepad-status` (`upload.py`, Hosting REST API), served with `Content-Type: application/json` and `Cache-Control: max-age=60`.

**Format.** A static copy of exactly the two Gatus paths the API reads:

- `/api/v1/endpoints/statuses`: Gatus's own JSON. Each endpoint has `key`, `name`, `group` and up to 50 `results` (`status`, `hostname`, `duration`, `conditionResults`, `success`, `timestamp`, sometimes `errors`).
- `/api/v1/endpoints/<key>/uptimes/{24h,7d,30d}`: a bare fraction, such as `1.000000`.

The demo sets `GATUS_BASE_URL=https://gethomepad-status.web.app`. The 18.x poller (`api/internal/gatus/poller.go`) reads the same two paths, so **it reads the snapshot as it is**. No change is needed. Every other path is a 404, and the API asks for no other path.

**Keys.** The seed gives each tile `gatus_key = demo_<slug>`, where the slug is the app's name in lower case with each run of other characters turned into `-`. Gatus keys an endpoint `<group>_<name>`. The endpoint list uses group `demo` and name = slug, so the keys match exactly.

**Gaps.**

- The homelab's copy of the endpoint list has 51 entries; the board has 52. **File Browser has no check**, so its tile reads UNKNOWN on the demo today. The list was copied from an older fork file.
- Nothing keeps the endpoint list and the board in step once the board moves here. The fork's `TestDemoGatusConfigCoversBoard` goes with the fork. This spec brings the list here, with a test (§6.10).

**Leaks.** None today. The 2026-11-28 snapshot holds 51 `demo_` keys and only the 51 public project hostnames. No private address or homelab name appears in it. Two rules keep it that way, both outside this repo: the publisher drops every key not starting `demo_`, and the homelab Gatus config lets only the vendored demo file create group `demo`. One soft spot: the publisher copies each result's `errors` text unchanged. Today the only one is a Nextcloud timeout. A DNS failure would print the resolver's address, which is a cluster address. The API never reads `errors` and the browser never sees the snapshot, so the demo doesn't pass it on. It is still public at the Firebase URL. Dropping `errors` in the publisher is a homelab follow-up (§13).

## 4. Checked against the code

Checked at `45d0c41` (gitea/main, 18.8.0 plus the draft of this spec). The fork was read at `51211c3` (`demo-seed`).

| Claim | What the code says |
|---|---|
| The lock is per email, 10 in 15 minutes | True. `loginFailPolicy` (`api/internal/api/ratelimit.go`): 10 failures in 15 minutes lock for 15 minutes. The key is the trimmed, lower-cased email, hashed (`loginFailKey`). `handleLogin` checks the lock before the password, so a locked email gets 429 even with the right password (`auth.go`). It is in memory, per process. |
| The per-IP limit runs before the handler | True. `POST /api/login` is `s.limited(..., s.loginLimit, s.handleLogin)` (`server.go`). `limited` is `perClient` (one bucket per `clientAddr`, 10 a minute, burst 10) and then the process ceiling (120 a minute, burst 20). The bucket is spent before the body is read, so exempting one account means reading the email first (§6.3). |
| The client address walks `X-Forwarded-For` from the right | True. `clientIP` (`clientaddr.go`): if the TCP peer is not a trusted proxy, the peer is the client. Otherwise it walks `X-Forwarded-For` from the last entry back and returns the first address that isn't trusted. With `HOMEPAD_TRUSTED_PROXIES` unset nothing is trusted, so on Cloud Run every request keys on `127.0.0.1`, the web container. |
| Env settings are read in `main` and passed in `Deps` | True. `HOMEPAD_MAX_ACCOUNTS` and `HOMEPAD_TRUSTED_PROXIES` are parsed in `api/cmd/homepad-api/main.go`, and junk stops the API. Flags use `truthyFlag` (`live_config.go`: `1/true/yes/on`, `""/0/false/no/off`, else unrecognized). |
| The library seed is safe on a public site | True. `SeedLibraryIfEmpty` (`storage/seed.go`) fills the App Library from `seed/homepad_seed.json` when `library_apps` is empty, under the migrate lock. `TestLibrarySeedIsPublicCatalog` holds it to public `https` project URLs. |
| The first adult becomes admin | True. `RegisterUser` (`storage/accounts.go`) makes the first adult admin, under the account lock (`withAccountLock`). `insertUser` is the one adult insert. **Without a seed, the first visitor to an empty demo becomes its admin.** |
| The fork's seed won't run on 18.x as written | True. The fork's `SeedDemoIfNoUsers` writes its own `INSERT INTO users` (the one that broke on `0016`) and `categories.user_id` / `services.user_id`, which `0021` dropped. Its board file is 52 entries in 12 categories, all public `https` sites with jsDelivr icons, slugs unique (sha256 `4bc90470…f8cf2ba`). |
| A visitor can lock others out today | True, three ways. (1) `POST /api/me/password` changes the shared password and ends every other session. (2) An admin can make a reset link for any adult and accept it. (3) A visitor can invite a second admin, who can demote or remove the demo account; `lockedTarget` refuses only your own account. Once removed, `users` isn't empty, so nothing reseeds. |
| A visitor can read the server's settings | True. `GET /api/admin/env-config` and `GET /api/admin/server-settings` return `GATUS_BASE_URL` and `HOMEPAD_TRUSTED_PROXIES`. |
| A visitor can make the server fetch private addresses | True, by design. The guarded client refuses link-local (which covers Cloud Run's metadata server), unspecified and multicast addresses, but **allows private and loopback** (`IsBlockedIP`, `api/internal/widgets/client.go`). On Cloud Run, loopback is the postgres sidecar and the other containers. |
| The standard web image can't take Cloud Run traffic as it is | True. Its nginx listens on 80 (fine: Cloud Run takes any container port) but doesn't proxy `/api` (`nginx.conf`: "do NOT proxy /api itself"). Compose replaces the whole config to add the proxy (`compose.yaml`, `deploy/compose/nginx.conf`). |
| The API reads the snapshot as it is | True. See §3. |

## 5. Scope

### In scope

- `HOMEPAD_DEMO`, `HOMEPAD_DEMO_EMAIL` and `HOMEPAD_DEMO_PASSWORD`, read at boot.
- The boot seed, ported to the household catalog and the account lock.
- The sign-in exemptions for the demo account, and a test of Cloud Run's `X-Forwarded-For` chain.
- The guards in §6.4 and §6.5.
- The 6-hour reset.
- The boot log line.
- `HOMEPAD_API_UPSTREAM` in the standard web image.
- The demo's Gatus endpoint list, kept in step with the board.
- Docs: `api/README.md` ("Demo mode"), `README.md` (the web option).

### Not in scope

- The Cloud Run deploy itself. Gus does it (§13).
- The snapshot publisher. It stays in the homelab and on the fork's `demo/sync-main` branch (§13).
- A demo banner, a pre-filled sign-in form, or hiding settings in the web app. The login stays published in `README.md` and on the site.
- A liveness check or a reset endpoint.
- Changing any limit, lock or guard for a normal install.
- `CHANGELOG.md` and the version bump. Those come with the 18.9.0 release.

## 6. Design

### 6.1 Settings

| Env var | Container | Default | Rule |
|---|---|---|---|
| `HOMEPAD_DEMO` | api | off | `truthyFlag` words. Any other value stops the API with `config: HOMEPAD_DEMO=… is not true or false`. |
| `HOMEPAD_DEMO_EMAIL` | api | `homepad@gethomepad.dev` | Read only when demo mode is on. Must pass the sign-in email check (`mail.ParseAddress`), else the API stops. |
| `HOMEPAD_DEMO_PASSWORD` | api | `homepad1` | Read only when demo mode is on. 8 to 72 bytes, else the API stops. Never logged. |
| `HOMEPAD_API_UPSTREAM` | web | unset | `http://<host>:<port>`, such as `http://127.0.0.1:8080`. Set, nginx proxies `/api/` there. Anything else stops the container (§6.8). |

`api.DemoFromEnv(getenv) (Demo, error)` parses the three API settings. `main` passes the result in `Deps.Demo`. The zero `Demo` is off, so tests and every existing caller get today's behaviour.

The demo account is the adult whose email matches `HOMEPAD_DEMO_EMAIL`, trimmed and case-folded, as `loginFailKey` does. It is found by email, not by id.

### 6.2 The seed

`storage.SeedDemoIfNoUsers(ctx, email, passwordHash) (DemoSeed, error)` runs after `SeedLibraryIfEmpty` and before the server listens. In one transaction under the account lock:

1. If `users` has any row, return "nothing done".
2. `insertUser(email, hash, "admin", "homepad")`. This is the insert every adult uses, so a new column can't break the seed the way `0016` broke the fork's.
3. If `services` and `categories` are both empty, insert the 12 sections in the fork's order (`sort_index` 0–11), then the 52 apps with name, URL, icon, description, section, `slug = demoSlug(name)` and `gatus_key = demo_<slug>`. Other columns take their defaults. If the catalog isn't empty, skip the board and say so in the log.

The board file is copied from the fork unchanged to `api/internal/storage/seed/homepad_demo_board.json` and embedded. The section order (`demoCategoryOrder`) and `demoSlug` come over too. The bcrypt hash is made in `main`, so the store gets a hash, never a password.

A failed seed stops the API (`log.Fatalf`), as a failed library seed does. A demo with no login is worse than one that is visibly down.

### 6.3 Sign-in

Only `POST /api/login` changes.

- **Per-IP limit.** With demo mode on, login is wrapped by `demoLoginLimited` in place of `perClient`. It reads the body (at most 4 KiB), puts it back for the handler, and skips the per-client bucket when the email is the demo account's. Every other email, and any body it can't read, spends the bucket as today. The process ceiling still applies to everyone.
- **Lock.** In `handleLogin`, when the email is the demo account's, skip the lock check and never record a failure. A wrong password is still a 401.
- **Other accounts.** No change. A visitor-made account is locked after 10 failures and keeps its per-IP bucket.

**Cloud Run's chain.** A request reaches the API like this:

| Hop | Adds to `X-Forwarded-For` | The API sees |
|---|---|---|
| Visitor | Anything it likes, or nothing | |
| Google's front end | The visitor's address, last | |
| Web container (nginx, `$proxy_add_x_forwarded_for`) | Its own TCP peer: Cloud Run's internal proxy, a link-local address | |
| API | | TCP peer `127.0.0.1` (nginx on localhost) |

So the API gets `[visitor's own entries,] <visitor>, <Cloud Run proxy>` from peer `127.0.0.1`. With `HOMEPAD_TRUSTED_PROXIES=127.0.0.1,169.254.0.0/16`, the walk skips the peer and the proxy and stops at the visitor's real address. Entries the visitor wrote sit to the left of it and are never read, even ones that claim to be `169.254.x.x`. No code changes for this: the setting and `clientIP` already do it. A test pins the chain, spoofed entries included (AC-012).

Cloud Run doesn't document the internal proxy's address. Gus's notes say nginx appends "its own peer". Gus confirms it in the deploy check (§13): nginx's access log prints the peer first on each line. If it isn't in `169.254.0.0/16`, he adds its range. A wrong range fails closed: every visitor shares one bucket, as when the setting is unset.

With demo mode on and `HOMEPAD_TRUSTED_PROXIES` unset, the boot line says so (§6.7).

### 6.4 What a visitor can't do

With demo mode on, these answer **403** and write nothing. Plain routes send the text `This is turned off in the demo.`. The server-settings routes send their usual JSON error, `{"error":"demo","message":"This is turned off in the demo."}`. Each refusal logs one line with the route and the actor's id.

| Route | When | Why |
|---|---|---|
| `POST /api/me/password` | the signed-in account is the demo account | Changes the shared password and signs everyone else out. |
| `POST /api/admin/accounts/{id}/reset-link` | the target is the demo account | Another way to change it. |
| `POST /api/password-resets/accept` | the link's account is the demo account | The same, for a link made another way. |
| `PATCH /api/admin/accounts/{id}`, `DELETE /api/admin/accounts/{id}` | the target is the demo account | A visitor-invited second admin could demote or remove it. Removed, nothing reseeds until the next reset. |
| `GET`, `PATCH /api/admin/server-settings`, `DELETE /api/admin/server-settings/{key}`, both `…/oidc/test` routes | always | Reads show the server's settings. Writes could open sign-up, lift the account cap, point SSO at a visitor's provider, or point Gatus anywhere. |
| `GET /api/admin/env-config` | always | Shows `GATUS_BASE_URL` and `HOMEPAD_TRUSTED_PROXIES`. |

Everything else stays an ordinary admin, because trying it is the point of the demo: editing the board and the App Library, invites and kids (within `HOMEPAD_MAX_ACCOUNTS`), backup, restore and import, Admin → Widgets and the other household settings, and your own preferences. What a visitor changes lasts until the next reset or cold start.

The web app needs one change. Admin → System shows "Server settings are hidden in the demo." when the read answers 403 `demo`, in place of "Reload the page to try again."

### 6.5 Outbound addresses

With demo mode on, `main` builds the guarded client with a public-only option. On top of today's guard it refuses private (10/8, 172.16/12, 192.168/16), loopback (127/8, ::1), carrier-grade NAT (100.64/10) and unique-local (fc00::/7) addresses. Like today's guard, it checks the resolved address, so a name that resolves to one is refused too.

It is the one client for every fetch: widgets and widget test, fetch-icon, weather and geocode, OIDC, and Gatus. The demo's Gatus is the public snapshot (§3), so it needs no exception. On Cloud Run this stops a visitor from reaching the postgres sidecar or the other containers on loopback. Cloud Run's metadata server is link-local, which today's guard already refuses.

### 6.6 The 6-hour reset

With demo mode on, a goroutine started after the seed resets the database every 6 hours. The interval is fixed and isn't a setting. With demo mode off, no goroutine starts.

A reset is one transaction under the account lock:

1. **Check it's a demo database.** The account with the lowest id must be the demo account. If not, log `demo: reset skipped: the first account isn't the demo account` and change nothing. This protects a real household that sets `HOMEPAD_DEMO` by mistake: its first admin is its own.
2. **Wipe.** `TRUNCATE … RESTART IDENTITY CASCADE` every table the migrations made, except the migrations bookkeeping table.
3. **Seed.** The library seed and the demo seed, in the same transaction, so no request ever sees an empty database. Sign-up waits on the account lock, so no visitor can register as the first admin in between.

After it commits, the API drops anything it caches from the database, so it answers as after a fresh boot. Everyone is signed out, as on a cold start. A failed reset rolls back, logs one line, and the API keeps serving. It tries again in 6 hours.

Cloud Run gives the instance CPU only while it serves a request, so the timer fires late on an idle instance. Then the next visitor's request wakes it. Most instances live about 2 hours (§2), so most never reset. The timer only bounds a long-lived instance.

### 6.7 Boot log

At boot, with demo mode on, one line:

```
demo: on for homepad@gethomepad.dev (no sign-in lock or per-client limit for it; password changes, server settings and private outbound addresses are off; the database resets every 6h)
```

With `HOMEPAD_TRUSTED_PROXIES` unset, the line ends `; HOMEPAD_TRUSTED_PROXIES is unset, so every visitor shares one sign-in limit`.

When the seed runs, a second line: `demo: seeded the demo login and the board (12 sections, 52 apps)`, or `demo: seeded the demo login; the catalog wasn't empty, so the board was skipped`. Each reset logs `demo: reset the database (12 sections, 52 apps)`.

### 6.8 The web image on Cloud Run

Cloud Run sends traffic to one container, on the port the service declares. The standard web image listens on 80. Cloud Run accepts that (`container_port = 80`), so the port needs no change. What it lacks is the `/api` proxy.

`HOMEPAD_API_UPSTREAM` adds it. An entrypoint script in `/docker-entrypoint.d/` runs before nginx starts:

- Unset or blank: it writes nothing. The image's config is byte-for-byte as today, with no `/api` location.
- Set to `http://<host>[:<port>]` (a host name or IPv4 address, no path, no credentials): it writes `/etc/nginx/snippets/api-proxy.conf` with the same `location /api/` block compose uses: `client_max_body_size 16m`, `proxy_pass`, and the `Host`, `X-Real-IP`, `X-Forwarded-For` (`$proxy_add_x_forwarded_for`), `X-Forwarded-Proto` and `X-Forwarded-Host` headers. `nginx.conf` includes it with a wildcard, so the file is optional.
- Anything else: the script prints `HOMEPAD_API_UPSTREAM=… is not http://host:port` and exits 1, which stops the container.

On Cloud Run, Gus sets `HOMEPAD_API_UPSTREAM=http://127.0.0.1:8080`. Compose and the homelab don't set it and are unchanged. The security headers come from the server block, so `/api` responses carry them as before.

### 6.9 Images for the demo

The 18.9.0 images are published to GHCR as `ghcr.io/finish06/homepad:18.9.0` and `ghcr.io/finish06/homepad-api:18.9.0`, for amd64 and arm64. These are the quickstart's images.

**Recommended: pull them through an Artifact Registry remote repository.** Gus makes one remote repository in us-central1 with `https://ghcr.io` as its upstream. Terraform then points at the release's digest through it, for example `…/ghcr/finish06/homepad-api:18.9.0@sha256:…`. Artifact Registry fetches and caches each image on first use. There is no Cloud Build, no local checkout and no hand-made `:demo` tag. The bytes are the published release, and a digest pin makes each deploy exact.

The other ways, and why not:

- **Keep Cloud Build from local checkouts.** It works today, but the demo runs a build nobody else runs, from a checkout Gus can no longer update from Gitea.
- **Copy each release into his existing Artifact Registry repo** (`gcloud artifacts docker images copy` or `crane copy`). Fine as a fallback. It is one more step per release, and it's easy to forget.
- **Pull straight from GHCR.** Cloud Run only deploys from Artifact Registry and Docker Hub, so this needs the remote repository anyway.

Postgres stays on Google's Docker Hub mirror, as now.

### 6.10 The demo's Gatus endpoint list

`deploy/demo/gatus-endpoints.json` comes into this repo: one endpoint per board app, group `demo`, name = slug, the app's URL, every 5 minutes, a 10 s timeout, and the conditions `[CONNECTED] == true` and `[STATUS] < 500`. A test with no database reads the board and the list and fails if they differ in any way. The file holds only the board's public URLs, so it is safe on the public mirror. The homelab Gatus config copies it from here, which gives File Browser its check. No generator script: the test prints the expected entry when one is missing.

## 7. User stories

- **US-1.** As a visitor, I sign in with the published login and see the 52-app board with live health, even if someone before me typed the password wrong 50 times.
- **US-2.** As a visitor, I can edit apps, make a kid, invite someone and try a restore, like a real admin.
- **US-3.** As the next visitor, the login still works whatever the last visitor did, and the board is back within 6 hours at most.
- **US-4.** As Gus, I run the standard release images on Cloud Run with env settings only.
- **US-5.** As a self-hoster who never sets `HOMEPAD_DEMO` or `HOMEPAD_API_UPSTREAM`, nothing about my Homepad changes.

## 8. Behaviour by case

| Case | Demo off (unset) | Demo on |
|---|---|---|
| Boot, empty database | Migrations, library seed. `setupNeeded` is true; the first person to register is admin. | Migrations, library seed, demo login and board. `setupNeeded` is false. |
| Boot, users exist | No change. | No seed. Exemptions and guards apply to the account with the demo email. |
| Boot, no users but a catalog | No change. | Demo login only; the board is skipped, with a log line. |
| 11 wrong passwords for the demo email | Locked for 15 minutes. | Not locked; the right password works at once. |
| 11 wrong passwords for another email | Locked. | Locked. |
| 20 sign-ins a minute from one address, demo email | 429 after 10. | All reach the handler, within the process ceiling. |
| Two visitors behind Cloud Run, trusted proxies set | Separate buckets. | Separate buckets. |
| Change the demo password, or remove the demo account | Works. | 403. |
| Server settings, env-config | Work. | 403. |
| Widget, fetch-icon or Gatus on a private or loopback address | Works. | Refused like a blocked address today. |
| 6 hours after boot | Nothing. | The database is wiped and reseeded, if its first account is the demo account. |
| Web container, `HOMEPAD_API_UPSTREAM` unset | No `/api` proxy, as today. | Same (it is a web setting, not part of demo mode). |

## 9. Acceptance criteria

### Settings

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-001 | `HOMEPAD_DEMO` takes the `truthyFlag` words. Unset, blank or false is off. Any other value stops the API with a `config:` error that names the variable. | Must |
| AC-002 | With demo mode on, `HOMEPAD_DEMO_EMAIL` defaults to `homepad@gethomepad.dev` and `HOMEPAD_DEMO_PASSWORD` to `homepad1`. A bad email, or a password under 8 or over 72 bytes, stops the API. With demo mode off, neither is read. The password never appears in a log line or a response. | Must |
| AC-003 | **Off by default.** With `HOMEPAD_DEMO` unset: an empty database is still empty after boot and `setupNeeded` is true; the published email is locked after 10 failures and shares the per-IP bucket; every route in §6.4 behaves as in 18.8.0; the outbound guard allows private and loopback addresses; no reset goroutine starts; no `demo:` line is logged. | Must |

### Seed

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-004 | With demo mode on and no rows in `users`, boot makes one admin with the demo email, the demo password and display name "homepad", through `insertUser`, under the account lock, after migrations and the library seed, before the API listens. | Must |
| AC-005 | In the same transaction, when `services` and `categories` are both empty, boot makes the 12 sections in the fork's order and the 52 apps with their URLs, icons, descriptions and sections, `slug = demoSlug(name)` and `gatus_key = demo_<slug>`. When the catalog isn't empty, the login is made, the board is skipped, and the log says so. | Must |
| AC-006 | The seed is idempotent. Once any user exists it writes nothing. Two seeds at once on an empty database make exactly one demo account and one board. | Must |
| AC-007 | `api/internal/storage/seed/homepad_demo_board.json` is the fork's file unchanged (sha256 `4bc904708fd0dc5e8c7ff534738cbfe412ffdb147b5689e18ee1aaed3f8cf2ba`). A test with no database checks: 52 entries; 12 sections, each in `demoCategoryOrder`; unique slugs; every URL and icon `https` on a public host, by the rules of `TestLibrarySeedIsPublicCatalog`. | Must |
| AC-008 | After a boot on an empty database, signing in with the demo login returns an admin. `GET /api/services` returns the 52 apps in 12 sections, and the account's `hiddenWidgets` is empty, so the health widget shows. | Must |

### Sign-in

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-009 | With demo mode on, 20 wrong passwords for the demo email followed by the right one signs in (200). The demo email gets no lock entry. The match ignores case and surrounding spaces. | Must |
| AC-010 | With demo mode on, 30 sign-ins in one minute from one client address with the demo email all reach the handler; none is a per-client 429. They still spend the process ceiling. | Must |
| AC-011 | With demo mode on, other accounts keep both limits: another email is locked after 10 failures, and from one address the 11th sign-in in a minute is a 429. Demo-email sign-ins don't spend that address's bucket. Register, invite, reset and OIDC limits are unchanged. The handler sees the same body with demo mode on and off. | Must |
| AC-012 | **Cloud Run's chain.** With `HOMEPAD_TRUSTED_PROXIES=127.0.0.1,169.254.0.0/16`, peer `127.0.0.1` and `X-Forwarded-For: <visitor>, 169.254.x.x`, the limit keys on the visitor. Two visitors get two buckets: the 11th failed sign-in from visitor A is a 429, and visitor B's next one isn't. A visitor that sends its own `X-Forwarded-For` (any address, including a `169.254.` one) still keys on its real address. With the setting unset, both visitors share the `127.0.0.1` bucket. | Must |

### Guards

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-013 | With demo mode on, the §6.4 account routes answer 403 `This is turned off in the demo.` for the demo account and change nothing: the password hash, role, sessions and reset links are as before. The same routes work for any other adult. | Must |
| AC-014 | With demo mode on, every server-settings route and `GET /api/admin/env-config` answer 403 `demo`. No row is saved, no outbound request is made, and no env value is in the body. | Must |
| AC-015 | With demo mode on, a widget save or test, fetch-icon, weather, OIDC or Gatus request to a private, loopback, carrier-grade NAT or unique-local address (by literal or by a name that resolves to one) is refused as a blocked address. A public address still works. | Must |
| AC-016 | With demo mode on, the demo admin can still edit the catalog and App Library, invite (within the cap), make and sign in kids, back up, restore and import, and change household and own settings. A second admin made by invite can do the same, but not the AC-013 actions on the demo account. | Must |
| AC-017 | Admin → System shows "Server settings are hidden in the demo." when the read answers 403 `demo`. No other web app change. | Should |

### Reset

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-018 | With demo mode on, a reset after a visitor's changes (apps edited, an account invited, a household setting changed, a session open) leaves the database as a fresh boot would: one demo admin, the 52-app board, the library seed, no other account or session. Responses after it match a fresh boot's. | Must |
| AC-019 | A reset is one transaction. A sign-up racing it can't become the first admin, and a failed reset changes nothing and leaves the API serving. | Must |
| AC-020 | A reset changes nothing when the lowest-id account isn't the demo account, and logs that it skipped. | Must |
| AC-021 | The reset runs every 6 hours only with demo mode on. A test with an injected clock sees one reset per interval; with demo mode off none runs. | Must |

### Boot, web image, release

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-022 | With demo mode on, boot logs exactly one `demo: on for <email> …` line (§6.7), with the trusted-proxies warning only when that setting is unset, plus one seed line when the seed runs. The password is never in it. | Must |
| AC-023 | No new route: `routes_test.go` passes unchanged. No migration. | Must |
| AC-024 | With `HOMEPAD_API_UPSTREAM` unset, the web image's served config has no `/api` location and is the same as 18.8.0's. Set to `http://127.0.0.1:8080`, `/api/…` is proxied there with the compose headers and the 16 MB body limit, and the security headers are on the response. Junk stops the container before nginx starts. | Must |
| AC-025 | `deploy/demo/gatus-endpoints.json` has one endpoint per board app, as §6.10 describes, and a test fails when they differ. | Must |
| AC-026 | It ships in 18.9.0 in the standard `homepad` and `homepad-api` images. There is no demo build. `api/README.md` describes the three demo variables, the reset and the Cloud Run settings; `README.md` describes `HOMEPAD_API_UPSTREAM`. | Must |

## 10. Risks

- **The demo is a public admin account.** A visitor can rename apps, point tiles at bad sites, or upload images as icons. Demo mode stops lockout and server access, not defacement. Cold starts and the 6-hour reset bound how long it lasts. Any admin-input bug that leads to script on the page becomes public on the demo; the CSP is the main guard.
- **Setting `HOMEPAD_DEMO` on a real install.** The seed does nothing when users exist, and the reset refuses a database whose first account isn't the demo account (AC-020). The exemptions and guards still apply, so the docs say plainly that a household should never set it.
- **A flood can still slow sign-in.** The demo email skips the per-IP bucket, so one client can use up the process ceiling (120 a minute) and everyone waits a few seconds.
- **A typo turns the demo into a stock install.** AC-001 stops the API instead.
- **Code that only runs on the demo.** The fork's seed broke on a schema change nobody ran it against. Here it uses `insertUser`, and the seed and reset tests run on every PR. A new table is wiped by the reset automatically, because the reset lists tables from the database.
- **The trusted-proxy range is a guess until Gus checks it.** A wrong range fails closed: everyone shares one bucket, as today on 17.0, which has no limit at all.
- **The reset signs everyone out.** So does every cold start, about 12 times a day.
- **Two instances.** Max instances = 1 is Gus's setting. Cloud Run can still run two briefly while it replaces an instance or rolls out a revision.

## 11. Test plan

Each AC with code has a test that fails before its change. Database tests run under `make test-db` (see `docs/testing.md`).

| AC | Test | Kind |
|---|---|---|
| AC-001, AC-002 | `api/internal/api/demo_config_test.go`: `DemoFromEnv` for unset, each true and false word, junk, a bad email, short and long passwords, defaults; the password in no error text. | Go, unit |
| AC-003 | `api/internal/api/demo_off_test.go`: with `Deps.Demo` zero, an empty store stays empty and `setupNeeded` is true; the published email locks after 10; the per-IP 429; every §6.4 route as in 18.8.0; a private-address widget test isn't refused by the guard; no reset runs. `main_test.go`: no `demo:` line with the var unset. | Go, DB |
| AC-004 to AC-006 | `api/internal/storage/seed_demo_test.go`: empty database → one admin, 12 sections, 52 apps with slugs and keys; second call writes nothing; non-empty catalog → login only; two goroutines at once → one account, one board; runs after a full `Migrate`. | Go, DB |
| AC-007 | `api/internal/storage/seed_demo_public_test.go`: the file's hash, counts, sections, slugs and the public-host rules. | Go, unit |
| AC-008 | `api/internal/api/demo_mode_test.go`: boot the server as `main` does on a fresh database, sign in, `GET /api/services`, `GET /api/me`. | Go, DB |
| AC-009 to AC-011 | `api/internal/api/demo_signin_test.go`: the counts with a fake clock; another email and the shared address; register, invite and reset limits unchanged; the same body with demo mode on and off. | Go, DB |
| AC-012 | `api/internal/api/clientaddr_cloudrun_test.go`: the §6.3 chain with the recommended setting, two visitors, spoofed entries, and the unset case. | Go, unit |
| AC-013, AC-016 | `demo_mode_test.go`: each account route against the demo account (403, nothing changed) and another adult (works); a second admin by invite; the AC-016 list as smoke calls. | Go, DB |
| AC-014 | `demo_mode_test.go`: each server-settings route and env-config is 403 `demo`, nothing saved, no env value in the body, no outbound call. | Go, DB |
| AC-015 | `api/internal/widgets/client_test.go`: the public-only option refuses each range by literal and by a resolver that returns one, and allows a public address; today's client is unchanged. `demo_mode_test.go`: fetch-icon and the Gatus client to a loopback `httptest` server are refused. | Go |
| AC-017 | `src/library/settings-server-settings.test.tsx`: a 403 `demo` read shows the demo line and no reload hint. | Unit |
| AC-018 to AC-021 | `api/internal/storage/demo_reset_test.go` and `demo_mode_test.go`: change things, reset, compare with a fresh seed; a sign-up racing the reset; a forced failure rolls back; a non-demo first account is skipped; the timer with an injected clock, on and off. | Go, DB |
| AC-022 | `api/cmd/homepad-api/main_test.go`: the line once, with the email, without the password, with and without the warning; the seed line once. | Go |
| AC-023 | `routes_test.go` unchanged. | Go |
| AC-024 | `scripts/ci/api-upstream.test.sh` (or a vitest infra test): the entrypoint script with unset, good and junk values; the written block. The Dockerfile guard runs `nginx -t` with and without the snippet. | Shell / unit |
| AC-025 | `api/internal/storage/demo_gatus_endpoints_test.go`: the list equals the board. | Go, unit |
| AC-026 | Release checklist. | Manual |

Gates: from `api/`: `go vet ./...`, `make test-db`. At the root: `npm run lint`, `npx vitest run`, the shell tests.

## 12. File plan

| File | Change |
|---|---|
| `api/internal/api/demo.go` | New. `Demo`, `DemoFromEnv`, `isDemoEmail`, `demoLoginLimited`, the 403 helpers, the reset loop. |
| `api/internal/api/server.go` | `Deps.Demo`; login wrapped by `demoLoginLimited` when on. |
| `api/internal/api/auth.go` | `handleLogin` skips the lock for the demo email. |
| `api/internal/api/password.go`, `adults.go` | The account guards. |
| `api/internal/api/server_settings_handlers.go`, `env_config.go` | 403 `demo` when on. |
| `api/internal/storage/seed_demo.go` | New. `SeedDemoIfNoUsers`, `ResetDemo`, `demoCategoryOrder`, `demoSlug`. |
| `api/internal/storage/seed/homepad_demo_board.json` | New, copied from the fork unchanged. |
| `api/internal/widgets/client.go` | A public-only option for the guard. |
| `api/cmd/homepad-api/main.go` | Parse the demo settings, hash the password, seed, log, build the client, start the reset loop. |
| `src/library/SystemSettings.tsx`, `src/library/serverSettingsApi.ts` | The AC-017 line. |
| `nginx.conf`, `Dockerfile`, `docker-entrypoint.d/40-homepad-api-upstream.sh` | `HOMEPAD_API_UPSTREAM` (§6.8). |
| `deploy/demo/gatus-endpoints.json` | New (§6.10). |
| `api/README.md`, `README.md` | Docs. |

## 13. Deploy

Gus deploys on Cloud Run; nothing here is for Joe or k3s. This spec is on the public GitHub mirror (`finish06/homepad`), which Gus can read.

**What Gus changes.**

1. **Max instances = 1** on `gethomepad-demo`. Keep min 0.
2. **Images** from the 18.9.0 release, by digest, through an Artifact Registry remote repository for `ghcr.io` (§6.9). Retire the Cloud Build `:demo` images.
3. **web container:** the standard `homepad` image, `container_port = 80`, `HOMEPAD_API_UPSTREAM=http://127.0.0.1:8080`. No other env.
4. **api container:** the standard `homepad-api` image with
   - `HOMEPAD_DEMO=true` (the demo login defaults are the published ones, so `HOMEPAD_DEMO_EMAIL` and `HOMEPAD_DEMO_PASSWORD` can stay unset);
   - `HOMEPAD_TRUSTED_PROXIES=127.0.0.1,169.254.0.0/16`;
   - `PORT=8080`, set explicitly so it never takes the ingress container's port;
   - `DATABASE_URL` to the postgres sidecar, as now;
   - `GATUS_BASE_URL=https://gethomepad-status.web.app`, as now;
   - `HOMEPAD_REGISTRATION` unset (`invite_only`) and `HOMEPAD_MAX_ACCOUNTS=12`;
   - `COOKIE_SECURE` unset (true).
5. **postgres sidecar:** unchanged. No volume, so a cold start stays a fresh database.
6. **Probes:** startup TCP probes as now. No liveness probe.

**Verify.**

1. `/version.json` shows 18.9.0 and the release sha.
2. The API's log has one `demo: on for …` line without the trusted-proxies warning, and a seed line.
3. Sign in with the published login: the 52-app board with the widget row, and health dots from the snapshot.
4. Admin → System says the server settings are hidden.
5. Read one line of the web container's access log: its first field is the peer nginx saw. If it isn't in `169.254.0.0/16`, add its range to `HOMEPAD_TRUSTED_PROXIES`.
6. From one network, 11 sign-ins in a minute for a made-up email: the 11th is a 429. From a second network (a phone off Wi-Fi), a sign-in at once is a 401, not a 429.
7. 11 wrong passwords for the demo login, then the right one: it signs in.

**Not in this spec, for Caleb.** A budget alert on the GCP project, which Gus offered. Caleb's call.

**Homelab follow-ups (Joe).**

- Copy `deploy/demo/gatus-endpoints.json` from this repo into the homelab Gatus config, so File Browser gets its check.
- Keep the fork's `demo/sync-main` branch: the snapshot image is built from it. Retiring `demo-seed` must not delete it.
- Drop each result's `errors` text in the snapshot publisher (§3). The API doesn't read it.
- The stale k3s `homepad-demo` namespace, and the Gatus check that still points at it.

## 14. Decisions

Caleb took every recommended answer on 2026-11-28.

| # | Question | Answer |
|---|---|---|
| D-1 | What does a junk `HOMEPAD_DEMO` value do? | **Stop the API**, as junk `HOMEPAD_MAX_ACCOUNTS` does. Read as off, a typo makes a stock install whose first visitor becomes admin. |
| D-2 | Which admin actions does demo mode turn off? | **Only those that lock others out, show the server's settings or reach private addresses** (§6.4, §6.5). Everything else stays on, and the reset undoes it. |
| D-3 | No users but a non-empty catalog at boot: seed the board? | **No. Make the login, skip the board, log it.** Inserting into a catalog could fail on a unique name and stop the API on every boot. |
| D-4 | How long can one visitor's changes last? | **At most 6 hours: an in-process reset in demo mode** (§6.6), as Gus recommends. Replaces the deploy-side reset of 0.1.0. Cold starts already wipe it about every 2 hours. |
| D-5 | What reseeds a database wiped under a running API? | **Nothing extra.** On Cloud Run the database and the API share an instance and start together. The 0.1.0 liveness check is dropped. |
| D-6 | Does the demo account also skip the process-wide sign-in ceiling? | **No.** The ceiling bounds bcrypt CPU for the whole process. |
| D-7 | Where does the demo's Gatus endpoint list live? | **Here, in `deploy/demo/`, with a test against the board** (§6.10). The board moves here, so the list should follow it. The publisher stays in the homelab. |
| D-8 | Where is demo mode documented? | **`api/README.md` and, at release, `CHANGELOG.md`.** Not in `.env.example` or the site's settings page, since only the demo should set it. `HOMEPAD_API_UPSTREAM` is a general web option and goes in `README.md`. |
| D-9 | How many Cloud Run instances? | **At most one.** Two instances mean two databases and visitors bouncing between them. |
| D-10 | How does the web image run on Cloud Run? | **The standard image with `HOMEPAD_API_UPSTREAM`** (§6.8). No Cloud Run variant. |
| D-11 | Where does Gus get images? | **GHCR, through an Artifact Registry remote repository, pinned by digest** (§6.9). |
| D-12 | Which outbound client does the Gatus poller use in demo mode? | **The same public-only one.** The demo's Gatus is a public snapshot. |

## 14a. As built

Built on 2026-11-29 in #787 and #788 (API) and #786 (web image). Where the code differs from the text above:

- **"Lowest id" (§6.6, AC-020).** User ids are random UUIDs, so the reset checks the oldest account (by creation time, then id), as migration `0007` does for the first admin. An empty `users` table also counts as not a demo database.
- **env-config's 403.** It sends the same JSON as the server-settings routes (`{"error":"demo",…}`), per AC-014. The web app doesn't call it.
- **Locks.** The reset holds the migrate and import locks as well as the account lock, so a restore can't run in the middle of it.
- **`HOMEPAD_DEMO_EMAIL`** must be a bare address; the `Name <a@b>` form stops the API.
- **Startup checks.** In demo mode the API won't start without a public-only outbound client and a password hash. The reset loop starts only after those checks pass, and the seed and reset refuse an empty hash.
- **What a reset clears in memory.** Saved server settings, the widget cache and its locks, weather settings and failed-login counts. It keeps the per-address limits and the Gatus statuses, which don't come from the database.
- **The demo account's own role or removal** answers 403 in demo mode, where it was 409 `self`.
- **Public-only ranges (§6.5).** Wider than listed: also 0.0.0.0/8, 192.0.0.0/24, 192.0.2.0/24, 198.18.0.0/15, 198.51.100.0/24, 203.0.113.0/24, 192.88.99.0/24, 240.0.0.0/4, fec0::/10, 2001:db8::/32 and Teredo 2001::/32, plus the IPv6 forms that wrap a blocked or non-public IPv4 (6to4, IPv4-compatible, IPv4-translated, Teredo, ISATAP, local-use NAT64). Since #790 the list follows the IANA special-purpose registries, adding local-use NAT64 `64:ff9b:1::/48`, `100::/64`, `100:0:0:1::/64`, IETF protocol assignments `2001::/23` (Teredo and benchmarking included), `3fff::/20` and `5f00::/16`, and letting through the entries the registry marks globally reachable (`192.0.0.9`, `192.0.0.10`, the `2001:1::1`–`3` anycast addresses, AMT, AS112, ORCHIDv2 and DRIP); and the guard for normal installs looks inside the same wrapped forms for a link-local address.
- **A changed demo email or password.** A new password takes effect on an empty database or at the next reset. A new email takes effect only on an empty database; on one with users, resets are skipped until it is empty. On Cloud Run every cold start is empty.
- **`HOMEPAD_API_UPSTREAM` (§6.8).** The block is `location ^~ /api/`, so API paths ending in `.png` or `.js` aren't taken by the static-asset rule. `compose.yaml` and `deploy/compose/nginx.conf` got the same `^~` fix. Host labels may contain underscores; an all-digit host must be a valid IPv4 address; a trailing `/` is refused. When unset, the script also removes a leftover `api-proxy.conf`. The image's `nginx.conf` gains one include line and a comment; with the setting unset, nginx serves the same config as 18.8.0.
- **Gatus list (§6.10).** The fork's file already had all 52 apps, so it came over unchanged. The homelab's copy is the older one with 51.

## 14b. Live check — 2026-12-01

Checked from outside against demo.gethomepad.dev on 18.9.0 (`e5b4054`), using §13 "Verify":

| Step | Result |
|---|---|
| 1. `/version.json` | 18.9.0, `e5b4054` ✓ |
| 2. `demo: on` log line, no trusted-proxies warning | Not checked from outside: needs the Cloud Run logs (Gus) |
| 3. Published login, board | Signs in as admin; 12 groups, 52 apps ✓. Health: 48 UP, 2 DEGRADED, Nextcloud DOWN (a real outage), File Browser UNKNOWN (no check in the homelab Gatus yet: Joe's follow-up in §13) |
| 4. Server settings hidden | `server-settings` and `env-config` both 403 `demo` ✓ |
| 5. nginx peer range | Not checked from outside: needs the web access log (Gus) |
| 6. Per-address limit | 12 sign-ins with made-up emails from one address: 11th and 12th are 429 ✓. The second-network half was not run |
| 7. No lockout for the demo login | 11 wrong passwords, then the right one: 200 ✓ |

**Left after 18.13.1, tracked on #783:**
- Gus: move the demo to 18.13.1, confirm max instances = 1 (D-9), and run steps 2 and 5.
- Joe: retire `demo-seed` (keep `demo/sync-main`); copy `deploy/demo/gatus-endpoints.json` into the homelab Gatus; drop `errors` in the snapshot publisher; delete the stale k3s `homepad-demo` namespace and its check.
- Caleb: the GCP budget alert.

## 15. Sign-offs

| Role | Who | Status |
|------|-----|--------|
| Product | Caleb | Approved 2026-11-28 — every §14 answer |
| Design | Kare | Not needed — one line of copy (AC-017) |
| Deploy | Gus | Deployed 18.9.0 on 2026-11-29. Moving to 18.13.1, with the two log checks (§14b) |
| Implementation | Claude | Built — #786, #787, #788 |

## 16. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-11-28 | 0.1.0 | Claude | First draft from #783 and a check of `363861e` and the fork's `demo-seed` at `51211c3`. |
| 2026-11-28 | 0.2.0 | Claude | Approved. Rewritten around the real Cloud Run demo (#783, Gus's facts): dropped the k3s, Pangolin and "Joe deploys" assumptions, the liveness reseed (old OQ-5) and the deploy-side reset (old OQ-4). Added the 6-hour in-process reset, max instances = 1, Cloud Run's `X-Forwarded-For` chain and its test, `HOMEPAD_API_UPSTREAM` for the web image, images through Artifact Registry, the status-data section, and the Gatus endpoint list. The Gatus client is public-only too. |
| 2026-11-29 | 0.3.0 | Claude | Built, not released: #786, #787, #788. §14a records where the build differs. |
| 2026-12-01 | 0.4.0 | Claude | Close-out for 18.13.1: live check of the 18.9.0 demo (§14b), the remaining deploy and homelab items, and the Deploy sign-off. |
