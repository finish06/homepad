# Configuration

Homepad is set with environment variables. In the quickstart they go in the
`.env` file next to `compose.yaml`. Every setting has a default except
`POSTGRES_PASSWORD`.

After you change `.env`, apply it with:

```bash
docker compose up -d
```

Compose recreates the containers whose settings changed.

This page lists every variable Homepad reads. A test
(`api/internal/api/docs_configuration_test.go`) fails if the API reads a
variable this page doesn't list, or if this page lists one it doesn't read. It
checks the web image's start script and the two compose files the same way.

## Two places to change a setting

Since Homepad 18.1.0, an admin can change most server settings in **Admin Panel
→ System**, with no restart. For each setting, Homepad uses the first of these
that is set:

1. A value saved in the Admin Panel.
2. The environment variable.
3. The built-in default.

Each row in the panel shows where its value comes from: `UI`, `env` or
`default`. **Reset** removes the saved value, so the environment value applies
again, or the default if the environment doesn't set it.

The tables below say "Admin Panel or env" for settings you can change in both
places, and "env only" for the rest. `DATABASE_URL` and `HOMEPAD_SECRET_KEY` are
never shown in the Admin Panel. Backups hold one server setting, the "Slow"
threshold (`GATUS_DEGRADED_MS`) saved in the Admin Panel, and no others.

### If a saved setting locks you out

Set the recovery flag on the API. In the quickstart, add it to `.env`:

```dotenv
HOMEPAD_SETTINGS_FROM_ENV_ONLY=true
```

Then run `docker compose up -d`. Without compose, set it on the `api`
container and restart it. Homepad then ignores every value saved in the Admin
Panel and uses the environment. Sign in, press **Reset** on the bad value in
**Admin Panel → System**, then remove the flag and apply again.

## API container

These are read by the `api` container. The quickstart `compose.yaml` passes
each one through from `.env`, except these: it sets `PORT` to `8080`, builds
`DATABASE_URL` itself, and doesn't pass the demo mode settings
`HOMEPAD_DEMO`, `HOMEPAD_DEMO_EMAIL` and `HOMEPAD_DEMO_PASSWORD`. A test checks
this list against both compose files.

### Server

| Setting | What it does | Default | Where to change it |
|---|---|---|---|
| `COOKIE_SECURE` | Sends the sign-in cookie over HTTPS only. Set it to `false` on plain `http://`, or nobody can sign in. `true`, `1` and `t` turn it on, and `false`, `0` and `f` turn it off (also `TRUE`, `True`, `T`, `FALSE`, `False`, `F`). Any other value counts as `true`. | `true` (the quickstart sets `false`) | Admin Panel or env |
| `HOMEPAD_TRUSTED_PROXIES` | The proxies Homepad trusts to pass on each visitor's address, so sign-in limits can tell people apart. A comma-separated list of addresses, ranges such as `10.0.0.0/8`, or host names. Host names are looked up at start and every 5 minutes. In the quickstart, include `web`. | empty: trusts no proxy, so everyone shares one limit | Admin Panel or env |
| `PORT` | The port the API listens on inside its container. Applies after a restart. The quickstart sets it to `8080`; don't change it there, since the web container sends `/api/` to that port. | `8080` | env only |
| `DATABASE_URL` | How the API reaches Postgres. The quickstart builds it from `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB`. Set it yourself only to use another Postgres. | built by compose | env only |

### Status

See [Connecting a status source](./monitoring.md).

| Setting | What it does | Default | Where to change it |
|---|---|---|---|
| `GATUS_BASE_URL` | Where the API reads live status, such as `http://gatus:8080`. Empty turns status off. Never sent to the browser. | empty (`compose.build.yaml`: `http://gatus:8080`) | Admin Panel or env |
| `GATUS_DEGRADED_MS` | A check that passed but took longer than this many milliseconds reads Slow. `0` turns Slow off. A whole number, 0 or more. The Admin Panel takes 0 to 600000. | `1000` | Admin Panel or env |

### Accounts

See [Accounts](./accounts.md).

| Setting | What it does | Default | Where to change it |
|---|---|---|---|
| `HOMEPAD_REGISTRATION` | `invite_only` (or `invite-only`): the first account signs itself up, and adults join by invite link. `open`: anyone who can reach Homepad can make an account. | `invite_only` | Admin Panel or env |
| `HOMEPAD_MAX_ACCOUNTS` | The most accounts, kids included, plus pending invites. `0` means no limit. A whole number, 0 or more. The Admin Panel takes 0 to 10000. Lowering it removes nobody. | `0` | Admin Panel or env |

### Sign-in

Single sign-on. See [Single sign-on](./single-sign-on.md). In the Admin Panel
these save together, and Homepad checks your provider before it saves.

| Setting | What it does | Default | Where to change it |
|---|---|---|---|
| `OIDC_ENABLED` | Turns single sign-on on or off. Off means local accounts only, and the single sign-on addresses answer 404. | `false` | Admin Panel or env |
| `OIDC_ISSUER` | Your provider's address, such as `https://id.example.com`. | empty | Admin Panel or env |
| `OIDC_DISCOVERY_URL` | Where Homepad reads your provider's settings. Empty uses the issuer's `/.well-known/openid-configuration`. | empty | Admin Panel or env |
| `OIDC_REDIRECT_URL` | Homepad's address followed by `/api/auth/oidc/callback`. Register it with your provider. | empty | Admin Panel or env |
| `OIDC_CLIENT_ID` | The client ID your provider gave Homepad. | empty | Admin Panel or env |
| `OIDC_CLIENT_SECRET` | The client secret your provider gave Homepad. Saved in the Admin Panel, it is encrypted with `HOMEPAD_SECRET_KEY` and never shown again. | empty | Admin Panel or env |
| `OIDC_ADMIN_GROUP` | People in this provider group become admins. | empty | Admin Panel or env |
| `OIDC_MEMBER_GROUP` | With invite-only sign-up, new people in this group get a member account on their first sign-in. | empty | Admin Panel or env |

### Keys and recovery

| Setting | What it does | Default | Where to change it |
|---|---|---|---|
| `HOMEPAD_SECRET_KEY` | 64 hex characters. Encrypts widget API keys and the client secret saved in the Admin Panel. Make one with `openssl rand -hex 32`. Keep a copy with your backups: if it changes, saved keys must be entered again. Without it, the clock, weather and web search still work. | empty | env only |
| `HOMEPAD_SETTINGS_FROM_ENV_ONLY` | `true` ignores every value saved in the Admin Panel and uses the environment. `true`, `1`, `yes` or `on` turn it on. `false`, `0`, `no`, `off` or empty leave it off. Any other value also leaves it off, and logs a warning. Reset still works while it is on. | `false` | env only |

### Demo mode

These run the public demo. Leave them unset. The quickstart `compose.yaml`
doesn't pass them.

| Setting | What it does | Default | Where to change it |
|---|---|---|---|
| `HOMEPAD_DEMO` | `true`, `1`, `yes` or `on` turns on demo mode: a shared demo login and board, reset every 6 hours. `false`, `0`, `no`, `off` or empty leave it off. Any other value stops the API. | `false` | env only |
| `HOMEPAD_DEMO_EMAIL` | The demo login's email. Read only in demo mode. | the public demo's | env only |
| `HOMEPAD_DEMO_PASSWORD` | The demo login's password, 8 to 72 bytes. Read only in demo mode. | the public demo's | env only |

## Web container

Read by the `web` image's start script.

| Setting | What it does | Default | Where to change it |
|---|---|---|---|
| `HOMEPAD_API_UPSTREAM` | Makes the web container send `/api/` to the API itself, such as `http://127.0.0.1:8080`. For one host, or a platform with no ingress. The value must be `http://`, a host name or IPv4 address, and an optional port. Anything else stops the container. | empty | env only |

You don't need `HOMEPAD_API_UPSTREAM` with the quickstart or with Kubernetes:
they route `/api/` themselves. The quickstart replaces the web image's nginx
config, so it ignores this setting. nginx looks up the host name once, when it
starts.

## Compose file

Read by `compose.yaml` (and `compose.build.yaml`) from `.env`, not by Homepad
itself.

| Setting | What it does | Default | Where to change it |
|---|---|---|---|
| `POSTGRES_PASSWORD` | The database password. The one value you must set. Make one with `openssl rand -hex 16`. | none: required | env only |
| `POSTGRES_USER` | The database user. | `homepad` | env only |
| `POSTGRES_DB` | The database name. | `homepad` | env only |
| `HOMEPAD_VERSION` | The Homepad release the quickstart runs, for both images. | the release `compose.yaml` was made for | env only |
| `HOMEPAD_WEB_PORT` | The port on your server where Homepad opens. | `8080` | env only |
| `COMPOSE_PROFILES` | `compose.yaml` only: set it to `gatus` to run the bundled Gatus, then set `GATUS_BASE_URL=http://gatus:8080`. `compose.build.yaml` always runs Gatus. Docker Compose reads this one itself. | empty | env only |
| `GATUS_VERSION` | The image tag of the bundled Gatus. | `v5.37.0` | env only |
| `HOMEPAD_API_CONTEXT` | `compose.build.yaml` only: where to build the API from. A path or a Git URL. | `./api` | env only |

## When a value is wrong

- A bad `HOMEPAD_MAX_ACCOUNTS` or `HOMEPAD_TRUSTED_PROXIES` stops the API at
  start, with a message that names the setting. If a good value is saved in the
  Admin Panel, the API uses that and starts, unless
  `HOMEPAD_SETTINGS_FROM_ENV_ONLY` is on.
- An unknown `HOMEPAD_REGISTRATION` logs a warning that says self-registration
  is disabled. It works like `invite_only`: the first account can still be
  made, and invites work.
- A `GATUS_DEGRADED_MS` that isn't a whole number, 0 or more, is logged, and
  the default of 1000 is used.
- A bad `HOMEPAD_SECRET_KEY` is logged, and Homepad runs as if it were unset.
- A `HOMEPAD_DEMO` that isn't one of the on or off words stops the API.

Check the API log with `docker compose logs api`.
