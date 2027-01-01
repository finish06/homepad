# Changelog

All notable changes to homepad are documented here.

Versions follow SemVer (Major.Minor.Patch) as declared in `package.json` — that
is the canonical app version and the one the footer version badge renders. The
"v7…v16" names are milestone/feature **codenames**, not version numbers; where a
codename maps to a release it is noted in the heading.

## [Unreleased]

- **A server failure no longer looks like an empty catalog.** When the first load of your apps fails, you now see "Couldn't load services" with a Retry button, instead of "No services yet" and "No apps yet. Ask an admin to add some." It shows in the health panel, with no Healthy or Down pill, or in the grid area if you hid the health widget (and for kids, whose health widget is hidden). Ctrl-K says "Couldn't load apps" with its own Retry instead of "Loading apps…" forever, the header shows no "Updated" time, and the App Library notes that it can't tell which apps are already on your dashboard. An app added during the failure no longer stands in for the whole list: the list is loaded again instead. A Retry that fails again is announced with the time of the attempt, in Ctrl-K too, and only when it really failed. Adding several apps during the failure loads the list once, not once per app. When a status refresh overlaps a reload of the list (after a backup import, or a Retry), the reloaded list always lands: imported apps show, deleted ones go, no status toasts fire for it, and the header's refresh or "Retry now" no longer says "Could not reach the status source" after the data did refresh. An app you add is never lost to a reload that was already on its way (after the first load, a backup import or a Retry): it stays on the dashboard when that older list lands. The health panel's Retry, Ctrl-K's Retry and an add during the same failure load the list once, and a double press of Retry sends one request. While the list couldn't be loaded, Ctrl-K shows only "Couldn't load apps" with Retry, never "No apps … match" for what you type. If your session has ended, Retry takes you to sign in instead of saying the list still couldn't load. A catalog that really is empty still reads as before, and a failed later refresh still keeps the last list on screen (#977).

## [18.19.0] — 2026-12-29 — Dependency and toolchain updates

**Upgrading.** Check these before you upgrade. (1) Database credentials, including the bundled compose.yaml and compose.build.yaml: `DATABASE_URL` is now read exactly as libpq reads it. In a URI, a user name, password or database name with a reserved character (such as `@ % / ? # [ ]`) or a space must be percent-encoded, and malformed percent-encoding is an error; in keyword/value form a literal backslash must be written `\\`. Both compose files put `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB` into the URI as they are, so if any of them has such a character the API will not connect after the upgrade. To fix a password, before upgrading, change it in the database first and only then in `.env` (`POSTGRES_PASSWORD` is read only when the data volume is first created), using only letters and digits: run `docker compose exec postgres psql -U <user> -d <database>` and at the prompt `\password <user>`, which asks for the new password without echoing it; then put it in `.env` and upgrade straight away, so the API restarts with the new password. The user and database are `homepad` unless you set `POSTGRES_USER` or `POSTGRES_DB`. The documented `openssl rand -hex 16` passwords are fine as they are. A user or database name with such a character has to be renamed. (2) If you bring your own Postgres through `DATABASE_URL`, it must be PostgreSQL 15 or newer; the bundled postgres:16 is fine. (3) If your `DATABASE_URL` uses `sslmode=verify-ca` with no root certificate configured, the server certificate's host name must now match; a root certificate set through `sslrootcert`, `PGSSLROOTCERT`, `~/.postgresql/root.crt` or `TLSConfig.RootCAs` keeps the old behaviour. (4) If you build the images or the web app yourself, you need Node 22.18 or newer on 22.x; Node 20, and Node 23 or later, are not supported. The published images already build on Node 22.24.

- **API dependencies updated.** The Go API now builds with pgx v5.14.1 (was v5.10.0), testify v1.12.1 (was v1.11.1) and golang.org/x/crypto v0.55.0 (was v0.53.0), plus the indirect modules they bring along. x/crypto stops at v0.55.0 because v0.56.0 and later need Go 1.26, and the API stays on Go 1.25. The pgx update brings security fixes GHSA-w722-7wvf-5whx (verify-ca host check), GHSA-xj8m-whmx-jxhc (simple-protocol SQL injection through identifiers), GHSA-m6r9-8553-h4xj (simple-protocol SQL injection through `E''` strings), GHSA-6h54-xp68-7vc5 (CopyFrom row injection), GHSA-95fj-3fxw-g62g (`require_auth` and `channel_binding=require` bypass), GHSA-j38q-h3ph-jjpq (simple-protocol batch SQL injection) and GHSA-w9rp-vfrh-q8vv (`Rows.Values` panic on malformed server responses). (#964)
- **Connection strings are read exactly as libpq reads them.** In a `DATABASE_URL` URI, malformed percent-encoding and interior spaces are now errors, and the user name and password end at the first `@` instead of the last. A password with reserved characters such as `@ % / ?` or a space must be percent-encoded in the URI. The bundled compose files build `DATABASE_URL` from the raw `POSTGRES_PASSWORD`, so if yours has these characters, see Upgrading (1); the documented `openssl rand -hex 16` passwords are unaffected. In keyword/value strings (`host=... user=...`), a backslash now escapes the next character, so a literal backslash must be written `\\`. (#964)
- **Date and time values.** A `date` value now rejects an impossible date such as `2024-02-30` instead of normalising it to `2024-03-01`. A `timestamptz` value scanned from the text format now comes back in `time.Local` (or the codec's `ScanLocation`), as the binary format always did; the instant is unchanged. (#964)
- **Web dependencies are up to date within their major versions.** Nothing changes in the app. `@base-ui/react` 1.9.0 → 1.10.0, `@fontsource-variable/inter` 5.3.0 → 5.3.2, `lucide-react` 1.82.0 → 1.96.0, `tailwind-merge` 3.7.1 → 3.7.3, `@testing-library/dom` 10.4.1 → 10.4.2, `@testing-library/react` 16.3.2 → 16.3.3, `@testing-library/user-event` 14.6.1 → 14.6.15, `@types/node` 22.19.19 → 22.20.8, `@types/react` 19.3.3 → 19.3.4, `eslint` 10.9.1 → 10.17.0 (range `^10.17`), `postcss` 8.5.34 → 8.5.35, `shadcn` 4.23.1 → 4.24.1, `typescript-eslint` 8.69.0 → 8.78.0. `@playwright/test` and `playwright-core` are now pinned to exactly 1.60.0 to match the CI image, and `@types/node` stays on 22.x. (#965 and #972)
- **Node 22.18 or newer to build.** `package.json` `engines` is now `^22.18.0` (was `^20.19.0 || ^22.13.0`), the Docker build stage moved from `node:20-alpine` to `node:22.24-alpine`, and `.nvmrc` pins 22.24. eslint 10.17 brings cache packages (`hookified` 3, `hashery` 3) that need Node 22.18 or newer (#972).
- **The browser gate has room on a busy runner.** Its job limit is now 40 minutes instead of 25. The suite takes about 21 minutes, and it ran past 25 when another pipeline shared the runner (#967).

## [18.18.3] — 2026-12-20 — Backlog cleanup

**Upgrading.** No database or config changes. One API change: `tilesAcross` must be written as a whole number, so `PATCH /api/categories/{id}` refuses `3.0` and a backup section with `"tilesAcross": 3.0` is skipped as an invalid item. homepad's own backups always write whole numbers.

- **The drag grip no longer covers the app icon.** In arrange mode, Compact and List tiles show the grip at the tile's left edge instead of on the icon's corner (phones keep it in the bottom corner, where it was already clear). It is still easy to grab on a touch screen, and nothing on the tile moves when you start or stop arranging (#943).
- **The Tiles across note gives the right reason.** When a box shows more tiles than its setting (on narrow screens, where every box is Auto), the ⋯ menu now says "Showing N here. Tiles across applies on wider screens." instead of "to fit the space" (#936).
- **Tile pencils have their own name.** A tile's pencil is now read as "Edit tile: Plex" (for example), so a tile called "Dashboard" no longer shares a name with the header's "Edit dashboard" pencil (#955).
- **Smaller fixes.** A tile's status button is placed after the boxes are laid out, in the same step, instead of being corrected a frame later. A menu placed inside a dialog now returns focus to its button on Escape; no menu sits in a dialog yet (#955, #899).
- **Box menus close when the layout changes under them.** If the window gets wider or narrower and the boxes move to a new number of columns, an open ⋯ menu closes and focus goes back to its button (#944).
- **Tiles across saves can't land out of order.** Picking several values quickly saves them one at a time, so the box always ends on your last pick. If the last save fails, the box goes back to what the server holds (#944).
- **Dragging a box is calmer.** A cancelled drag moves nothing. Dropping a box twice in a row restarts its highlight. The picture of the box stays under your finger or pointer even when the area around the grid scrolls, and it never makes the page wider or taller (#937, #944).
- **Screen readers name every box.** Each box is now a region named by its title, not only Favorites (#944).
- **Fewer "ResizeObserver loop" notices** in the browser console. Opening a box's rename row or delete question no longer causes one. If that also makes a classic scrollbar appear, the browser may still log one, but the boxes are placed for the new width in the same frame (#944).
- **Image builds can't hang for hours.** The GitHub image builds stop after 45 minutes instead of waiting out the 6-hour default, as the v18.18.2 web build did (#959).
- **The preview tooling's envsubst download is bounded too.** `scripts/preview/install-envsubst.sh` fetches its package with a 10 s connect timeout, a 3-minute cap and 3 retries, like the kubectl download in #907 (#959).
- **No personal details or internal host names** in specs, notes, tests and this changelog in the public mirror. A test keeps them out (#947).
- **Signing out is classed as a public route,** since it needs no session. Nothing changes for you (#947).
- **Checks.** New browser checks for the box layout: content fits at the smallest tile, Uncategorized is last, the kid board and "Show only these" pack the same way, a tile drag in a packed box, named boxes, and accessibility at every screenshot step. The no-layout-shift check now sweeps from 660 to 2000px (#944). The API reference check also covers the Handler column, the demo-mode notes and the access legend, and skips with a message in a checkout that has only `api/`. The scan that keeps internal hosts and personal details out of the public mirror now runs on every PR, an API-only one too. The ADD docs manifest is no longer committed (#947). The colour checks now count every colour in a string, both sides of a ternary and plainly named values, catch suffixed retired names, and look for `color-scheme` in TS, TSX and HTML too (#896).

## [18.18.2] — 2026-12-12 — Clearer header menus

**Upgrading.** No database, API or config changes.

- **A pencil edits the page.** The header's gear is now a pencil named "Edit dashboard". Its menu starts with **Arrange apps**. For admins, **Add apps** and **Add custom app** sit under **Administration**, the same heading the avatar menu uses, because both change the apps everyone shares. Members see a short note there about what arranging changes (#952).
- **The avatar menu holds you and the household.** It no longer has "Go to my dashboard" or a "My Dashboard" heading. **My settings** comes right after Appearance. Ctrl-K still has "Go to my dashboard" (#952).
- **On a 360px phone the pencil no longer sits over the search button.** The search button moves a little to the left instead, and on the narrowest phones the "homepad" name is cut short rather than drawn over it (#952).

## [18.18.1] — 2026-12-11 — Docs and a compose fix

**Upgrading.** No database or API changes. If you use `compose.yaml`, take the new copy: it passes one more setting to the API and changes one default.

- **The settings recovery switch works with compose.** `HOMEPAD_SETTINGS_FROM_ENV_ONLY=true` in `.env` now reaches the API, so you can get back in after a bad value in Admin Panel → System. Before, `compose.yaml` and `compose.build.yaml` did not pass it on (#946).
- **`GATUS_DEGRADED_MS` is no longer set by default** in the compose files or `.env.example`, so the Admin Panel shows it as "default" rather than set from the environment. The API still uses 1000 ms. An existing `.env` that sets it keeps working (#946).
- **New docs.** `docs/configuration.md` lists every setting the app reads, and a test keeps it matching the code. `docs/api-reference.md` lists all 76 API routes and who may call each one, also checked by a test. `docs/architecture-diagrams.md` shows how requests, sign-in and status checks flow (#945, #946).

## [18.18.0] — 2026-12-09 — Boxes that fill the gaps

**Upgrading.** One database migration (`0027`) adds a `tiles_across` column to boxes. It runs on its own when the API starts. Existing box widths carry over: Quarter becomes 2 tiles across, Third 3, Half 4 and Full Auto. The old width column is kept in step, so rolling back to 18.17.0 works. Backups gain an optional `tilesAcross` field; older backups still import.

- **No more empty gaps.** Each box now moves up into the highest space its width fits, in your settings order, instead of sitting in rows of equal height. On a busy dashboard the page is about half as tall (#930).
- **Boxes narrow when it helps.** A box gets narrower when that lets it sit higher, as long as it stays short. It never gets wider than its setting (#930).
- **Tiles fill their box.** Tiles stretch to the box's width, so there is no empty strip beside them, and they never get smaller than a set minimum for each density (#930).
- **"Tiles across" replaces Width.** In a box's ⋯ menu, choose Auto or 1 to 6 tiles. It is a maximum. If a box shows a different number to fit the screen, the menu says so. On narrow screens (3 tile columns or fewer) every box uses Auto (#930, #939).
- **Arranging moves nothing.** Box headers keep the same height in view and arrange mode. While you drag a box, each header shows its position, the target box gets an outline, and a caption reads "Move to position N of M". This works with mouse, touch and keyboard (#930).
- **Narrow boxes keep a readable title.** In a one-column box the status chips move to a second line, so the title stays at least 96px wide at every screen width. Dragging a box no longer widens the page on an iPad (#939).

## [18.17.0] — 2026-12-07 — Simpler arrange mode

**Upgrading.** No database, API or config changes.

- **One menu per box.** In arrange mode, Rename, Width and Delete box sit in one ⋯ menu on each box, so the box header stays on one line, even on a phone. Width is four choices: Quarter, Third, Half and Full. The menu works with the keyboard, and Escape puts you back on ⋯ (#723, #915).
- **A bar that stays in view.** While you arrange, a solid bar under the top bar says "Editing for everyone" and holds Add apps, Add box and Done. It stays put as you scroll. On a phone it reads "For everyone · + Apps · + Box · Done" (#915).
- **Members get a way out.** A member picking favorites sees "Picking favorites" and Done. Before, the only way out was the Gear. Kids keep their star button (#915).
- **Add box moved into the bar.** The dashed "+ Add box" row at the end of the grid is gone (#915).
- **One set of icons.** The drag grips, the pencil, the star and the close buttons are now drawn icons, so they look the same on every device. The status symbols ✓ ▲ ✕ ? don't change. The unpinned star now shows at full strength so it's easier to see (#915).
- **Done puts you back on the Gear,** and after you delete a box, focus moves to the next box's ⋯ (#915).

## [18.16.0] — 2026-12-07 — Status history and a smarter search

**Upgrading.** No database or config changes. The API adds two fields to each check, `durationMs` and `slow`. Older clients ignore them.

- **Press an app's status to see its history.** A panel shows how long the app has been in its current state, its uptime over 24 hours, 7 days and 30 days, its latest response time, and its last 20 checks. On a phone it opens as a sheet from the bottom. On an iPad or computer it opens next to the tile (#719, #903).
- **Slow checks stand out.** A slow check shows as an amber ▲ on the tile's strip and in the panel, and its tooltip gives the time ("Slow · 1.9 s") (#903, #906).
- **Uptime numbers stay current.** The 24h, 7d and 30d figures update on every refresh (#903).
- **The rest of the tile still opens the app.** Kids' boards don't change and don't get the panel (#903).
- **Ctrl-K does more than find apps.** It runs actions from the menus ("Theme: Dark", "My settings", "Refresh status", "Log out"…), showing only the ones your role can use. Start with `>` to see actions only (#721, #902).
- **Jump to a group.** Type a group's name in Ctrl-K and pick it. The page scrolls there and folded groups stay folded (#902).
- **Filters in Ctrl-K.** `status:down`, `status:slow`, `group:media` and `is:favorite` narrow the list, and you can add a name after them. Type `status:` or `group:` on its own to pick from the values (#902).
- **Search rows show status in words** ("✕ Down · 6m", "▲ Slow"), matching the tiles. A hint line under the box explains the filters. Ctrl-K doesn't keep a list of recent picks (#902).
- **For developers:** the JS bundle budget is now 152,000 B gzip, raised from 147,500 because the two features together exceed the old budget. The search engine loads lazily (#902).

## [18.15.1] — 2026-12-05 — Design system follow-ups

**Upgrading.** No database or config changes. 18.15.1 is 18.15.0 plus fixes.

- **Discard and Replace darken on hover again.** The red backup and restore buttons now darken when you point at them. Nothing moves, and they don't react while disabled (#883, #892).
- **The logo is easy to read** in light and dark mode. It now uses the link colour (#892).
- **Option buttons wrap on very narrow screens.** Choices like Tile density flow onto a second row instead of running off the edge, and the Theme choice in the account menu never squeezes its labels (#892).
- **Menus open reliably on a quick second tap.** Closing one Manage, account or gear menu and quickly opening another could snap the new one shut. A closing menu now returns focus only if nothing else has opened (#898).
- **For developers:** the infra colour checks share one file walker and no longer mistake `'#add'`-style strings for colours, and `color-scheme` sits outside the CSS layers (#895). Remaining coverage gaps: #896.

## [18.15.0] — 2026-12-04 — A new look

**Upgrading.** No database or config changes. **Needs a recent browser:** Safari or iPadOS 16.4 or newer, Chrome or Edge 111 or newer, or Firefox 128 or newer. An older tablet will show the page without its styling.

- **A new look.** homepad now uses the same design as the other household apps: cleaner cards, clearer type (Inter), and the same buttons, menus and dialogs everywhere (#865, #867, #868, #869).
- **Dark mode is gray now, not navy.** Light mode is a plain light gray (#868).
- **Status says what it means.** Each app shows a symbol and a word: ✓ Online, ▲ Slow, ✕ Down, or ? Not monitored, and a slow, down or unmonitored app's card has its own edge. You no longer have to tell colours apart (#872, #878).
- **Controls stay still.** Picking an option recolours the whole button; nothing grows, shrinks or jumps when you tap it, and option labels are never cut off (#876, #884, #886).
- **Groups are easier to scan.** Each group heading shows how many apps are up ("✓ 6 up"). Phones show two apps per row (#878).
- **Clock, weather and Health are solid cards.** Only the top bar is see-through (#868).
- **Adding an app** opens a panel from the bottom on a phone and a centred window on an iPad or computer, with the Add button always in reach (#874).
- **Sign-in, settings, accounts, menus and messages** all moved to the new controls (#875, #876, #877, #880).
- **The accent colour picker is gone.** homepad's colour is indigo for everyone. If you had picked another colour, homepad ignores it; nothing else changes (#868).
- **Kids' board:** still big tiles and nothing to edit; a badge appears only when an app isn't working (#877).
- **Known:** the red Discard and Replace buttons in backup restore no longer change on hover (#883).

## [18.14.0] — 2026-12-03 — Steadier first load

**Upgrading.** No database or config changes. 18.14.0 includes 18.13.1.

- **Outage times read like the health chip.** A tile now says "Offline · 1d" instead of "Offline · 1560 min", using the same 6m / 2h / 1d steps as the chip (#821).
- **The dashboard no longer stacks its boxes on a first visit.** With no saved layout, boxes used to paint stacked, then jump into columns once the scrollbar appeared. They now size from the row's real width from the first frame (#842, #854).
- **The page no longer shifts down as the clock loads.** The clock and weather area keeps its final height from the start (#843).
- **The search box says "Search…" on narrow screens** with web search on, instead of a cut-off "Search apps an…" (#844).
- **Muted text is easier to read.** Light-mode secondary text and the dark health chip labels now clear the contrast rules with room to spare (#776).
- **For developers:** browser tests run on fewer workers and retry once on mobile, so they no longer fail at random on busy runners. Reusing a preview server already on the port is now opt-in. The login timing test can't be tripped by load; the strict check is opt-in (#743, #744, #762, #795, #796, #800, #805, #845).

## [18.13.1] — 2026-12-01 — Demo mode, closed out

**Upgrading.** No app, database or config changes. 18.13.1 is 18.13.0 plus docs.

- **The public demo moves to this release.** demo.gethomepad.dev has run the standard images in demo mode since 18.9.0. It now runs 18.13.1, so it shows Favorites, accent colours and the newer health view (#783).
- **Demo mode was checked on the live demo:** the shared login can't be locked out, server settings stay hidden, and sign-ins with unknown emails are still limited per address. The spec records the check and the few hosting follow-ups that remain (#783).

## [18.13.0] — 2026-12-01 — Your accent, everywhere

**Upgrading.** No database or config changes. 18.13.0 includes 18.12.0.

- **Your accent colour now runs through the app.** Focus rings, the health "find" ring, Save, Open, Add, sign-in and the settings switches all use the accent you picked, in a shade that stays readable. Yellow and orange no longer give a faint focus ring in light mode (#724, #820).
- **Health names stay readable on smaller screens.** The health list shows 1 app on phones, 2 on tablets and 3 on wide screens, so app names are no longer cut to nothing (#816).
- **Health text is easier to read.** "down" and "slow" now meet contrast rules on the list and on app tiles. The "Show only these" switch has a visible edge (#817, #818).
- **The phone health card no longer jumps.** It holds its size while loading, and its status light sits next to the headline (#819).
- **The dashboard loads in its final columns** on return visits, instead of jumping into place (#773).
- **On an iPad held upright,** "Updated just now" no longer hides under the search box (#774).
- **The weather credit link is easier to tap** (#775).
- **For developers:** tests wait longer on busy CI runners instead of failing at random (#828), and the 1024–1439px widget layout is now covered by browser tests (#772).

## [18.12.0] — 2026-11-30 — Favorites

**Upgrading.** No database or config changes. 18.12.0 includes 18.11.1.

- **Favorites box.** Apps you star now show in a Favorites box at the top of your dashboard, in the same order as on the page. Each person has their own. Starred apps also stay in their usual boxes. If a star fails to save, you see a message (#717).
- **"Only you see this."** While an admin arranges the dashboard, the Favorites box says it is only theirs, since the rest of the arrangement changes for everyone (#717).
- **Recently opened is gone.** The Recently opened row above the boxes has been removed; Favorites does its job. The list it kept in your browser is cleared on first load (#717).
- **The ★ is easier to see in light mode.** Its colour now meets contrast rules and matches the Favorites box (#822).

## [18.11.1] — 2026-11-30 — Remove app fixes

**Upgrading.** No database or config changes. 18.11.1 includes 18.11.0.

- **One remove question at a time.** In the app edit dialog, only one "Remove app" question can be open at once (#811).
- **Focus after removing an app** no longer jumps to the wrong place when two removals overlap or the app's box isn't on screen. It lands on the next app's edit pencil (#811).
- **"Already on the dashboard?"** no longer asks for an app whose address is a path like `/grafana`, and paths now compare like full addresses: a trailing slash or a `#` part doesn't count, and letter case does (#811).
- **"Show only these"** no longer loses keyboard focus when it was on a box's fold arrow, a box title or Recently opened, including when the box folds again after the filter turns off (#812).

## [18.11.0] — 2026-11-30 — Remove an app

**Upgrading.** No database or config changes. 18.11.0 includes 18.10.0.

- **Remove an app.** Admins can remove an app from its edit dialog with "Remove app". It asks first and names the app. If the remove fails, the tile comes back and you see an error. There is no undo (#801).
- **No more accidental duplicates.** Adding an app from the App Library that is already on the dashboard now asks first. "Add another" still adds a second copy if you want one (#801).
- **Security:** the check that stops Homepad from fetching addresses it shouldn't now also catches those addresses when they are written in IPv6 forms that carry an IPv4 address. This applies to every install, not only the demo (#790).
- **Health list fixes:** keyboard focus is no longer lost when "Show only these" hides the app you were on, finding an app no longer shows an unrelated "saved groups" message, nothing moves focus while you arrange, and a press made while the dashboard reloads is no longer dropped (#720).
- **For developers:** three tests that failed at random under load now wait for the right thing (#747, #780, #789).

## [18.10.0] — 2026-11-29 — Health names what's wrong

**Upgrading.** No database or config changes. 18.10.0 includes 18.9.0.

- **Health names the apps that need attention.** When something is down or slow, the health widget lists it, for example "Sonarr · down 6m" or "Immich · slow 2.4 s". Up to 3 show (2 on phones), then "+N more", which opens the full list. Press one to jump to its tile; a folded group opens first (#720).
- **"Show only these"** filters the dashboard to the apps that need attention. A bar above the grid has "Show all apps". It lasts until you reload, and it turns off by itself when everything is back up or the status is out of date. Kids see the list but not the filter.
- **Longer outages read "at least".** When every recent check failed, the tile and the list say so, for example "Offline · 100+ min", instead of a plain "Offline".
- **Slow apps show their current response time.** Before, the time from the first load stayed on screen.
- **Widget settings save reliably.** If one save hangs, your later changes are still saved. A save that fails now says "Couldn't save — try again." (#777).
- **Widget settings are clearer.** A widget an admin turned off for everyone shows its switch as off, and says your choice is kept. "Counts and meter" says to turn on Health first. The clock, weather and health cards line up on the left (#777).

## [18.9.0] — 2026-11-28 — Demo mode

**Upgrading.** No database or config changes. Nothing changes unless you set the new settings below. 18.9.0 includes 18.8.0.

- **Demo mode (`HOMEPAD_DEMO=true`, off by default)** lets the public demo at demo.gethomepad.dev run the standard images. On an empty database it creates the shared demo login and the demo board, and it resets them every 6 hours. The demo account can't be locked out, its password can't be changed, and visitors can't see internal addresses or make the server fetch private ones. Settings are in `api/README.md` (#783).
- **`HOMEPAD_API_UPSTREAM`** lets the web image send `/api` to an API at another address, for example a second container in the same Cloud Run service. Unset, nothing changes. API paths that end in `.png` or `.js` now always reach the API (#786).

## [18.8.0] — 2026-11-28 — Health as a widget

**Upgrading.** One database migration (`0026_hidden_widgets`) runs on API boot. It copies each person's current choices into the new widget list, so nobody's dashboard changes. 18.8.0 includes 18.7.0.

**Day-zero change: the copy runs once.** If you roll back to 18.7.x and change widget settings there, 18.8.0 ignores those changes when you roll forward again. Kids created while on 18.7.x will see Health. Rolling back itself is safe: 18.8.0 keeps the old settings in step, so 18.7.x shows each person what they chose.

- **Health is now a widget** next to the clock and weather. They share one card style and one area, and on wide screens (1440px and up) they sit on one row. Health's space is held while services load, so the page no longer jumps (#745).
- **Admins can turn Health off for the household** in Admin → Widgets. It is on by default. Status toasts, the alert bell, tile dots and group status bars still work with it off.
- **Each person picks their own widgets** in My settings → Widgets: Clock, Weather, Health, "Counts and meter" and "Numbers on tiles". This replaces the "Show status bar" and "Show widgets" switches. Kids keep their defaults.
- **API:** `GET/PATCH /api/me` has `hiddenWidgets`, and the widget info has `health`. `showHealthBar` and `showWidgets` still work, with a deprecation warning, until 19.0.0. Backups write the new list and the old fields, and old backups still import.
- **Tests:** API test packages each get their own database, so `go test ./...` runs in parallel (#730). The kid-accounts mobile test no longer races (#739).

## [18.7.0] — 2026-11-26 — UI review, first batch

**Upgrading.** No database or config changes. 18.7.0 includes 18.6.0.

- **Group headers:** every group shows its app count, a status bar in the health meter's colours, and an "N down" badge. Adults can fold a group; the folded groups are saved per user through the existing collapse API, so they follow you across devices and into backups. Kids see the count, bar and badge but can't fold. Every group shows open while arranging. If the saved folds fail to load, folding still works on screen but isn't saved that visit, so the saved set is never overwritten (#718, #746, #753).
- **Loading and empty states:** the dashboard loads into a skeleton at the real grid size, drawn from the last layout this device showed you, so nothing jumps. An empty dashboard and an empty box now say what to do, with a button to the App Library for the people who can add apps (#722, #736).
- **Quick wins (#725, #735, #740):**
  - The browser's address bar and native controls follow the theme.
  - Tap "Updated Xs ago" to refresh now.
  - Notices pause while you hover or focus them, have a close button, and status changes link to the app.
  - The gear menu supports the arrow keys, like the user menu.
  - Down and degraded apps differ by shape as well as colour.
  - The App Library is grouped by category and has an Added filter.
  - Sign-in has a show-password button and a Caps Lock hint, and errors are read out at once.
  - Members no longer see "Add apps", since they can't add apps.
- **Cleanup:** unused styles from the old tile design are gone (#724, dead CSS only).

## [18.6.0] — 2026-11-24 — Content-Security-Policy

**Upgrading.** No database changes. If you put your own nginx config in front of Homepad, add the `Content-Security-Policy` line from `nginx-security-headers.conf` to it. Homepad works without it, but isn't protected. 18.6.0 includes 18.5.0.

- **Security:** Homepad now sends a full Content-Security-Policy. Scripts and styles load only from Homepad itself; the one inline script (the theme check in `index.html`) is allowed by its hash. App icons can still come from any http or https address, and an Inline overlay tile can still show any http or https app. Everything else stays on Homepad's own address (#529).
- **Operators:** the image, `compose.yaml` and `deploy/compose/nginx.conf` all send the new policy. If you run your own nginx config in front of Homepad, copy the `Content-Security-Policy` line from `nginx-security-headers.conf`. Staging and prod need the line in their ConfigMap and a `rollout restart` of `homepad-web`; `specs/SPEC-cleanup-18.6.0.md` §7 has it.
- Screen readers now hear the recent checks on a tile, for example "Last 20 checks: 19 up, 1 down", when the uptime display is on (#477).
- Decisions, recorded in `specs/DECISIONS.md`: the sparkline dots stay unfocusable, so the keyboard tooltip is dropped (#477). Dragging a tile keeps the current slide-aside look (#403). The bento-grid idea is parked (#346).
- **For developers:** a new browser test serves the built app with the real policy and fails on any policy error, across sign-in, the dashboard, Inline overlay tiles, settings and the kid board. A unit test fails if the inline script changes and its hash in the policy does not.
- **For developers:** Go tests that make and drop a scratch database now check its name ends in `_test` before they connect. Two migration tests used names without it. A new test fails if any test reads `DATABASE_URL` itself instead of going through `dbguard` (#256).

## [18.5.0] — 2026-11-24 — QA and test reliability

**Upgrading.** Nothing to do. There are no app or database changes; deploy order doesn't matter.

- **Operators:** the staging and preview deploys now stop with "HOMELAB_READ_TOKEN secret not set" when that secret is missing or empty. Before, it failed with a 404 that looked like a moved file (#578).
- **For developers:** removing an adult (Accounts → Manage ▾ → Remove, since 18.0.0) has more tests. Reset links made for them stop working, and a member can be removed in the browser. Another test lists every database column that points at an account and what removing it does; a new one fails the test until someone decides (#591).
- **For developers:** browser tests now cover what staging can't show: an adult who only uses single sign-on (no reset link item, no Password section), the Copy link button on a secure page, the help line when trusted proxies are empty, and a wait of several minutes after too many tries (#606, #607, #610).
- **For developers:** kid-accounts TC-001 on the phone project passes 50 of 50 runs in the CI image. The 1x fix from #570 holds; at the phone's own 3x it fails every time (#552, #553, #567).
- Docs: each row of the M7 weekly growth table names the getHomepad #26 weekly pull it came from, with its time (#540).

## [18.4.0] — 2026-11-24 — Member role name, uptime hint, docs fixes

**Upgrading.** Deploy the API first, then the web image. There are no database changes.

- **API clients: the member role is now `member`, not `user`.** `/api/me`, the accounts list and the invite routes send `"role": "member"` (#599). Sending `"role": "user"` still works until 19.0.0; the answer has a `Warning` header saying it is deprecated. A script that checks for `"user"` in a response must check for `"member"` instead. The database is unchanged, and old backups restore as before.
- **Operators:** log lines for invites and role changes say `role=member` instead of `role=user`.
- My settings explains "Show uptime display": recent checks show at every tile density, and the 24h, 7d and 30d figures only at Large (#488).
- The System section note says Reset goes back to the environment value, or to the default when the environment doesn't set one.
- **Operators:** `compose.build.yaml` runs the same pinned Gatus as `compose.yaml` (`GATUS_VERSION`, default `v5.37.0`) instead of `latest`. `.env.example` now lists `GATUS_VERSION`; the old `GATUS_IMAGE` line is gone, and compose no longer reads it.
- Docs: Reset, `COOKIE_SECURE`, `HOMEPAD_SECRET_KEY` and the settings reload time now match what the code does. Tile icon colours stay per service; the decision is in `specs/DECISIONS.md` (#352).

## [18.3.0] — 2026-11-24 — UI fixes and test setup

**Upgrading.** Deploy the web image. There are no database or API changes.

- The status dots in ⌘K search and the alert history have a thin dark edge, so green, amber and grey dots are easy to see on white (#262).
- Those dots glow in their own colour. An unknown status no longer glows red (#263).
- If part of the app fails to load (for example during an update), you see a short message with **Reload** and **Close** instead of a blank page (#341).
- In arrange mode, tapping the ★ no longer opens the tile editor by mistake at Compact and List density (#513).
- An old "Retry now" message no longer comes back the next time status data goes stale (#451).
- The Inline overlay hint in the tile editor now says what happens when a site blocks embedding (#335).
- Screen readers can use the "Show uptime display" switch while server settings load (#376).
- **For developers:** `npx vitest run` works on a clean checkout. The bundle-budget and app-icon tests build the app themselves, once per run, so there is no `npm run build` step first. They always check the current code.
- **For developers:** `npm run test:all` runs every check CI runs, for the web app and the API. It says which checks could not run on your machine and why. It installs nothing.
- **For developers:** `docs/testing.md` says which checks CI requires before a merge and what QA reviews. CI is the one that decides.
- **For developers:** the preview render test no longer needs root. If `envsubst` is missing, it fetches the pinned one into `~/.local/bin`.
- **For developers:** the coverage table prints even when a test fails.
- **For developers:** new tests check that `compose.build.yaml` builds the API and web from the same folders the release builds use, and that browser tests never reuse the shared QA browser's cache.
- **For developers:** the staging API rollout script and its test now also run on macOS.

## [18.2.0] — 2026-11-23 — API cleanup

**Upgrading.** Deploy the API image. There are no database changes.

- **Sign-in change:** sign-in no longer checks the 8-character minimum. An account whose password is shorter, from before that rule, can sign in again. A wrong short password now gets "invalid email or password" (401), not a 400. New passwords still need 8 characters.
- **Response change:** `POST /api/services` now returns the saved `gatus_key`. Adding an app from the library now returns `clickAction`, `iframeSameOrigin` and `gatus_key`, like the other app responses.
- Saving your display settings writes them all at once. If the save fails, none of them change.
- The server settings contract now says numbers must be sent as JSON numbers. `"1500"` in quotes is refused; send `1500`. This was already how the API behaved.
- The fetch-icon contract now says its errors are plain text, which is what the API sends and what the tile editor shows.
- Workflows pin every outside action to a fixed commit, so a moved tag can't change what CI runs.
- **For developers:** the integration tests now also check the database server before they empty it. A fresh database is marked as a test database on first use. A database that already has homepad tables but no mark is refused, and the error gives the one SQL line that marks it. A `make db-up` database made before this release needs that line once.
- Small fixes: a memory leak of one lock per deleted widget, a setting that could skip its lock, stale code comments, and missing tests.

## [18.1.0] — 2026-11-23 — Admins change server settings in the Admin Panel

**Upgrading.** Deploy the API first, then the web image. Migration `0024` adds the `server_settings` table. It starts empty, so every setting keeps its `.env` or default value. Migration `0025` records who last saved the "Slow" threshold and when.

- Server settings can now be changed in **Admin Panel → System**: secure cookies, trusted proxies, the Gatus address, the "Slow" threshold, sign-up, the account limit and single sign-on. They apply at once, with no restart.
- **New rule: a value saved there wins over the environment.** Each row shows where its value comes from, and **Reset** goes back to `.env`.
- To ignore saved values, set `HOMEPAD_SETTINGS_FROM_ENV_ONLY=true` and restart the API. Reset still works while it is on.
- Single sign-on can be turned on or off with no restart. Before a sign-in change saves, Homepad checks the provider. If no admin has a password, it asks for a test sign-in first.
- The client secret saved in the panel is sealed with `HOMEPAD_SECRET_KEY` and is never shown again.
- The "Slow" threshold can be reset to the server default.
- Changes need a confirm on the server too when they could lock people out or weaken sign-in limits.
- `GET /api/admin/env-config` is deprecated. It stays until 19.0.0.
- Backups still hold no server settings.
- Homepad is now one repo: the API lives in `api/` in `finish06/homepad`. `finish06/homepad-api` is archived. Both images keep their names.

## [18.0.1] — 2026-11-22 — Fixes from the 18.0.0 release

**Upgrading.** Deploy the API and web images as a pair, API first. There are no database changes.

- The reset-link and invite-link dialogs no longer have a large empty space under the link.
- If pending invites can't load, Accounts still lists everyone and you can still manage kids. Only the invites part shows an error, with its own Retry.
- An invite or reset link opened in a tab that already shows Homepad now opens its screen, and the link leaves the address bar. Before, nothing happened until you reloaded.
- The Copy and Copy snippet buttons in Import from Homepage now work when you reach Homepad over plain http. If the browser won't copy at all, the snippet is selected and Homepad tells you how to copy it yourself.
- What's new now opens on its own the first time you load Homepad after an upgrade, once per browser. A browser that has never opened Homepad before, and kid devices, don't get it.
- When a backup restore can't use an app's icon, the preview now says what happens: an app that's already here keeps its current icon, and a new one shows initials.
- In What's new, the 16.7.4 fix has the amber "bug-fix" label, not a grey one.

- API responses now also refuse to be shown inside another page, like the rest of Homepad.
- Looking up invite and reset links has its own shared speed limit, separate from sign-in.
- A backup now records the real Homepad version on every build, not "dev".
- Restoring an unchanged backup no longer clears app icons it can't use. The app keeps its current icon.
- `SESSION_SECRET` is gone from `.env.example` and the build compose file. Homepad never used it.

## [18.0.0] — 2026-11-22 — One app list for the household, managing adults, and safer sign-in

The app list now belongs to the household. Every admin edits the same list,
and it stays when an account is removed. This is why the version is 18.0.0.

**Back up the database first.** The upgrade changes the database in a way
that can't be undone. Take a backup of the database before you upgrade. For
example:

```sh
docker compose exec -T postgres pg_dump -U homepad homepad > homepad-before-18.sql
```

Use the user and database names from your `.env`.

**No way back.** You can't go back to 17.x after this upgrade. To go back,
restore the database backup.

**Hidden copies.** Some old, hidden copies of apps are moved out of the way.
Nobody could see them. They go to a table called `catalog_archive`, and the
API log says how many, once. To look at them:

```sh
docker compose exec postgres psql -U homepad -c "select kind, former_owner_email, row->>'name' from catalog_archive"
```

**An admin must exist.** If the database has apps but no admin account, the
API stops at start-up with: "migration 0021: the catalog has apps but no
admin account exists. Make one account an admin, then restart." To make an
account an admin:

```sh
docker compose exec postgres psql -U homepad -c "update users set role = 'admin' where email = 'you@example.com'"
```

**Backup files are version 2.** A backup made on 18.0.0 has `schemaVersion` 2.
It has the same fields as version 1, plus each app's overlay sign-in
setting. 18.0.0 still restores backups made on
17.x. Homepad 17.x refuses a version 2 file: it says the file is from a newer
Homepad.

**Managing adults.** Admins can now remove an adult, or make someone an admin or a member, in Administration → Accounts. Homepad always keeps at least one admin.

**Passwords.** An admin can make a one-time reset link for an adult. It
works for 24 hours. You can change your own password in My settings. If you
are the only admin and forget your password, run
`docker compose exec api /homepad-api reset-link you@example.com` on the
server.

**Single sign-on under invite-only.** With invite-only sign-up, single
sign-on only creates accounts for people in your admin group, or in the new
`OIDC_MEMBER_GROUP`. Others need an invite. This includes installs with no
`HOMEPAD_REGISTRATION` set, which are invite-only since 17.1.0. People who
already have an account are not affected. To keep letting your household in
through PocketID, make a member group and set `OIDC_MEMBER_GROUP`. A failed
single sign-on now lands on the sign-in screen with a plain message, not a
text page. The PocketID steps, for groups and for verified emails, are in
[docs/single-sign-on.md](./docs/single-sign-on.md).

**Sign-in speed limit.** Sign-in now has a speed limit. If a proxy sits in
front of Homepad, set `HOMEPAD_TRUSTED_PROXIES` to its address. In the
quickstart, that's `web`, plus your proxy if you have one. Without it,
everyone shares one limit. Scripts that sign in in a loop need to slow down.
After 10 wrong passwords in 15 minutes, an email can't sign in with a
password for 15 minutes. Single sign-on and signed-in devices keep working,
and a reset link from an admin clears the lock.

**If you skipped 17.1.0.** Single sign-on needs a verified email, and on
plain `http://` it needs `COOKIE_SECURE=false`. In PocketID, open
Settings → Users and turn on "Mark as verified" for each person, and turn on
"Emails verified by default" for new people. Details:
[docs/single-sign-on.md](./docs/single-sign-on.md).

**Overlay apps.**

- Apps that open in the overlay are now more locked down by default. Apps you
  already set to open in the overlay keep working as before. For new ones that
  ask you to sign in every time, turn on 'Let this app keep its sign-in' in the
  app's settings. Only do this for apps you trust.
- Homepad can no longer be shown inside another page or dashboard.

**Upgrading.** Deploy the API and web images as a pair, API first. Nobody is
signed out by this upgrade. The API runs three migrations on start-up: `0021`
moves the app list to the household, `0022` adds reset links, and `0023` adds
the overlay sign-in setting.

The quickstart `compose.yaml` now pins `18.0.0` for both images.

## [17.1.0] — 2026-11-20 — Household accounts, backup and import, and status widgets

**Upgrading:** deploy homepad-api 17.1.0 first, then the web image. The API
runs two automatic migrations: `0019` adds an `invites` table, and `0020` adds
widget settings. Existing accounts, apps and dashboards stay as they are.

**Household accounts are invite-only by default.** `HOMEPAD_REGISTRATION` now
defaults to `invite_only` in `compose.yaml`, `compose.build.yaml`,
`.env.example` and the API. The first account on a fresh install signs up and
is the admin; the sign-in screen shows **Set up Homepad** for it. After that,
an admin adds adults with invite links or **+ Add an adult**, and the sign-in
screen has no **Create account**.

**Check your mode** in **Admin Panel → System → Registration mode**:

- `open` set in `.env` (or an older `compose.yaml`, which passed `open`): it
  keeps working, and Accounts shows a warning. Set
  `HOMEPAD_REGISTRATION=invite_only` and run `docker compose up -d` to close it.
- `invite_only`: nothing changes, except the sign-in screen stops offering
  **Create account**.
- no `HOMEPAD_REGISTRATION` at all (for example a hand-written Kubernetes
  manifest): **sign-up closes on upgrade.** Existing accounts are untouched.
  Add adults with invite links.

**Add an adult.** In **Administration → Accounts**, **+ Add an adult** makes a
link for a member or an admin. It works once, for 7 days, and they pick their
own email and password. Pending invites are listed there, and you can revoke
one. The `user` role now reads **member**.

**SSO needs a verified email (security fix).** Single sign-on now links or
creates an account only when the provider says the email is verified
(`email_verified` is true). Before this, anyone who could set an email address
at the provider could sign in as the Homepad account with that address. A
sign-in with an unverified email is refused. In PocketID:

- existing users: **Settings → Users**, edit the user, and turn on the toggle
  next to **Email** ("Mark as verified");
- new users: **Application Configuration → Email**, and turn on **Emails
  verified by default**;
- or set `EMAILS_VERIFIED=true` in PocketID's environment.

**Plain-HTTP installs need `COOKIE_SECURE=false` for single sign-on too.** The
single sign-on cookie now follows `COOKIE_SECURE`, the same as password
sign-in. If you serve Homepad over plain `http://`, set `COOKIE_SECURE=false`,
or the browser drops the cookie and single sign-on fails. The quickstart
`compose.yaml` already defaults to `false`. Over HTTPS, keep
`COOKIE_SECURE=true`.

**Sign-in fixes.** Sign-in now does the same work for every email, so it no
longer shows which emails have accounts. A new password over
72 bytes is refused with a clear message. Accented letters and emoji count as
more than one byte. Before this, such a password failed with a server error.

**Every admin edits the same catalog.** A second admin's edits used to fail or
vanish. Now they change the shared catalog, like the first admin's.

**Kids see changes sooner.** A kid's dashboard checks for changes every 20
seconds, so an app you tick shows within 30 seconds.

**Account limit.** `HOMEPAD_MAX_ACCOUNTS` caps accounts plus pending invites.
Unset means no limit.

**Backup and import.** **Backup and import** is a new section at the end of the
Admin Panel, for admins only. You can:

- download a backup of the whole dashboard as one file;
- restore a backup, with **Merge** (adds and updates, deletes nothing) or
  **Replace** (deletes every app, section and App Library offer first, after
  you type `REPLACE`). A restore shows a preview first, and it is all or
  nothing;
- import from a Homepage config (`services.yaml`, and optionally
  `bookmarks.yaml` and `settings.yaml`). An import only adds.

With **Include people** ticked, a backup holds email addresses, so keep it
private. A backup never holds passwords or sign-ins. A restore can be up to
16 MB; the quickstart `compose.yaml` allows that. Details are in
[docs/backup-import.md](./docs/backup-import.md).

**Status widgets.** Tiles can show up to three numbers from Jellyfin, Sonarr
or Radarr. A strip at the top of the dashboard can show a clock and the
weather, and ⌘K can offer "Search the web". An admin turns the clock, weather
and web search on in **Admin Panel → Widgets**, and adds an app widget in the
tile's editor. Each viewer can hide widgets in **My settings → Show widgets**.

Jellyfin, Sonarr and Radarr keys can only be saved when `HOMEPAD_SECRET_KEY` is
set on the API. It is 64 hex characters, for example from
`openssl rand -hex 32`. Keep a copy of it. If it is lost or changed, saved
widget keys have to be entered again. The clock, weather and web search work
without it. Only the weather calls out of your network, to Open-Meteo. Details
are in [docs/widgets.md](./docs/widgets.md).

The quickstart `compose.yaml` now pins `17.1.0` for both images.

## [17.0.0] — 2026-10-30 — Kid accounts, and sign-ins that survive a restart

**Everyone is signed out once when you upgrade.** Sign-ins used to be kept in
the API's memory; they are now kept in Postgres. The ones in memory can't be
carried over, so deploying 17.0.0 signs every account out, one time. Everyone
signs in again as usual, and from then on restarts and upgrades don't sign
anyone out. This is why the version is 17.0.0.

**Upgrading:** needs homepad-api 17.0.0, which runs two automatic migrations:
`0017` adds a `sessions` table, and `0018` adds the kid role and each kid's app
list. Neither changes existing accounts, apps or dashboards. Deploy the API and
web images as a pair, API first. Rolling back to 16.7.x signs everyone out
again and turns kid accounts off; the new tables can stay where they are.

**Kid accounts.** An admin can now give a child their own dashboard with only
the apps you choose, usually on the family iPad. A kid account is a name and a
color: no email and no password. In **Administration → Accounts**, tap **+ Add a
kid**, tick the apps that kid can see (grouped by your sections, with search),
and save. Then, on the iPad, open the kid and tap **Sign in this device as
*name***. That signs you out on the iPad and signs the kid in, in one step. A
kid stays signed in for 180 days, and every use pushes that out again.

**What a kid sees.** Their apps, in their sections, as large tiles. They can
open an app, search their apps, pick favorites with the ☆ button, change the
theme and accent color, and sign out: their menu is their name, Appearance and
**Sign out**. There is no edit mode, no App Library, no adding or editing tiles,
nothing from the Admin Panel, and the health panel is off. The server refuses
those changes for a kid too, not just the screen. Apps you add to the catalog
later stay hidden from every kid until you tick them, and a change to a kid's
list reaches their dashboard within about a minute, without a reload. The kid
editor also lists each device the kid is signed in on, with **Sign out** for a
lost or handed-down iPad.

**Homepad hides apps; it doesn't block them.** The server never sends a kid an
app that isn't on their list: not on the dashboard, not in search, not in the
status data. But Homepad is a launcher, not a filter. A kid who types an app's
address into Safari, or follows a bookmark, gets there, and only that app's own
login stands in the way. To block websites or keep the iPad on Homepad, use the
iPad's Screen Time and Guided Access. Also set `HOMEPAD_REGISTRATION=invite_only`:
with registration open, a kid who signs out can create an ordinary adult
account, and that sees every app. Setup steps and the details are in
[docs/kid-accounts.md](./docs/kid-accounts.md).

**Sign-ins survive restarts.** Restarting or upgrading the API no longer signs
anyone out. An adult's sign-in lasts 30 days and is renewed as it's used. Only
a hash of each sign-in token is stored, never the token itself.

**Uploaded icons show for everyone.** An icon uploaded for an app only showed
for the account that owns the shared catalog, the first admin. Every other
account, including a second admin, saw the placeholder instead. Now everyone
sees it.

The quickstart `compose.yaml` now pins `17.0.0` for both images.

## [16.7.4] — 2026-10-13 — A clean App Library for new installs

No migrations. Existing installs see no change.

**A new install's App Library now starts with 52 well-known self-hosted apps**,
such as Jellyfin, Immich, Home Assistant, Grafana and Paperless-ngx, grouped by
category and linked to each project's site. Until now it started with a list of
the maintainer's own services, which meant nothing to anyone else. The App
Library is only filled on a brand-new, empty install, so an existing Homepad
keeps its library exactly as it is.

The quickstart `compose.yaml` now pins `16.7.4` for both images.

## [16.7.3] — 2026-10-13 — Install it with one file

No migrations. Nothing changes inside the app; this release is about getting it
running.

**Installing Homepad no longer means building it.** Until now, running Homepad
yourself meant cloning the repo and building both the web app and the API from
source. Now there are published images for both, and installing is four lines:

```bash
mkdir homepad && cd homepad
curl -fsSLO https://raw.githubusercontent.com/finish06/homepad/main/compose.yaml
echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)" > .env
docker compose up -d
```

The images are `ghcr.io/finish06/homepad` and `ghcr.io/finish06/homepad-api`,
tagged by version (`16.7.3`, `16.7`, `16`), and built for both amd64 and arm64,
so ARM boards such as a Raspberry Pi work too. Gatus, for live status, is now
optional: turn it on with one line in `.env`. If you build from source, that
file is now `compose.build.yaml`.

**The Docker setup now sends the same security headers as the hosted app**, and
its health check works. The check asked for `localhost`, which inside the
container means IPv6, while the web server only listens on IPv4, so Docker
never reported the app as healthy.

**A new README** that starts with what Homepad is, a screenshot, the demo and the
install, with the developer material moved to `docs/development.md`.

## [16.7.2] — 2026-10-12 — Testing the admin screens, and testing where QA actually runs

No migrations. No change to the app itself: nothing you see or do is different
from 16.7.1. This release records work on how homepad is tested.

**The admin screens are now tested in a real browser.** The Admin Panel and the
form for adding a custom app had never been checked the way the rest of the
dashboard is: opened in an actual browser, at iPad and phone sizes, and clicked
through. Both are now. That covers whether they fit the screen, whether their
buttons can be pressed, what they send when you save, and what happens when a
save fails.

**The browser tests now run on QA's machines.** QA reviews every change on
machines that can't launch an ordinary browser, so the tests borrow one that
runs alongside them. Five test files skipped that step, and under load the rest
could quietly fall back to a browser that couldn't start. Both made QA's runs
fail for reasons that had nothing to do with the change under review. Both are
fixed, and checked by tests of their own.

**Two QA questions answered.** A note that the search box sat "8px off centre"
at one window width turned out to be the scrollbar: the search box is exactly
centred in the visible page, and that width is now tested.

## [16.7.1] — 2026-10-12 — Choosing how a tile opens, at a glance

No migrations. Frontend only. Upgrading from 16.7.0 is a single step.

**How a tile opens is now three buttons, not a dropdown.** In the tile editor,
*Click action* shows New tab, Same tab and Inline overlay side by side, so you can
see every option and which one is set without opening a menu. One line under the
buttons explains the selected choice. For Inline overlay, that line also warns that
some sites refuse to be embedded and that a fallback link appears when they do. The
buttons are full-size touch targets on iPad and phone, and work from the keyboard.
Nothing is saved until you press Save, the same as before.

**Under the hood.** A change to tile size is now saved outside React's render step,
so a rendering retry can't send it twice or out of order. Several behaviours that
were already correct (alert history, settings that revert when a save fails,
two-line tile names) now have tests that fail if they regress. A CSS rule that
could never apply was removed. Staging deploys now clean up their temporary files
and credentials on every exit path. Several design specs were corrected to match
what actually shipped.

## [16.7.0] — 2026-10-12 — Favorites stay put until you mean to change them

No migrations. Frontend only. Upgrading from 16.6.x is a single step.

**The favorite ★ only toggles in Arrange apps.** It used to be live on every tile
all the time, in the tile's own corner, so a slightly-off tap meant to open an app
could unpin a favorite instead — with no undo. Now the star is a control only while
you are arranging. Outside Arrange apps a favorite still shows its ★, so you can see
what is pinned; it just can't be knocked off by accident. Tiles you haven't
favorited show no star at all while you browse.

**Everyone can use Arrange apps now.** Favorites are yours, not the admin's, so the
mode that holds the star has to be open to everybody — in 16.6.0 it was admin-only.
For non-admins it does one thing: pin and unpin your favorites. Arranging the shared
catalog, renaming or deleting categories, and editing tiles all stay with admins.

**Tapping a favorite's corner opens the app.** The star has an enlarged touch area
so it is easy to hit while arranging. Left as it was, that area would have swallowed
taps meant for the tile while you browse. It doesn't — that corner opens the app
like the rest of the tile.

**Under the hood.** Staging deploys could fail at random *after* they had already
succeeded — a shell detail in our own deploy step, now fixed. A check that keeps an
internal hostname out of the public app had been quietly skipping itself instead of
running; it now runs, and fails loudly if it can't. And the app's download size now
has a budget, set from how much the last nine releases actually grew, so an
accidental bloat is caught before it ships.

## [16.6.0] — 2026-09-25 — Tile size moves into your settings

No migrations. Frontend only. Upgrading from 16.5.x is a single step.

**Tile size now lives in My settings.** The Large / Compact / List switch used to
sit permanently above your grid. It is a preference you set once, so it has moved
in beside the other two — "Show status bar" and "Show uptime display" — and the
row it occupied is gone, giving the grid that space back. Your current choice
carries over untouched; nothing about how tiles look has changed.

**"Edit dashboard" is now "Arrange apps".** The gear item does one thing — let an
admin drag tiles around and edit them — and the old name promised more than that.
It now sits directly under "Add apps", since adding and arranging are usually the
same trip. It still does exactly what it did, and still only appears for admins.

**Keyboard users can reach every tile size.** Arrow keys on the size switch moved
the selection but not the keyboard focus, so after one press the control stopped
responding and you could not get past the neighbouring option. Arrow keys now walk
the whole way round in both directions.

**Under the hood.** A request helper could drop its content type when a caller
supplied custom headers — no feature hit that path, but it would have bitten the
next one. Three stale code comments and twenty-one spec headers that disagreed
with the code were corrected, and a handful of long-open reports were verified and
closed.

## [16.5.2] — 2026-09-23 — What's new actually shows what's new

No migrations. Frontend only.

**The changelog you open from the footer was two releases out of date.** On
16.5.1 it still showed 16.4.0 as the newest release, so the two features and the
fix from 16.5.0 and 16.5.1 — the tile history dots, the "Recently opened" row,
the dark-mode flash fix, the centred search box — were never listed. The version
badge next to it was correct the whole time, which made the gap easy to miss.

Both releases are listed now, and the app will not let this happen again: a check
in the build fails if the changelog's newest entry is not the version being
released.

## [16.5.1] — 2026-09-23 — Search box sits centred again

No migrations. Frontend only.

**The search box is centred.** It had been sitting about 90px left of the middle
of the header at every window size — close enough to look intentional, far enough
to notice once you saw it. It now lands on the centre line whether the window is
1024px or 2560px wide.

The cause was a layout that reads as centred in the markup but is not: the header
spread its three pieces — wordmark, search, and the clock/gear/bell/avatar cluster
— by putting equal gaps between them. Equal gaps only centre the middle piece when
the two outer ones are the same width, and they never were. The right-hand cluster
is much wider than the word "homepad", so the search box got pushed left by half
the difference.

A browser test now measures the distance from the search box to the header's centre
at three window widths and fails if it drifts more than 4px, so this cannot come
back unnoticed.

## [16.5.0] — 2026-09-22 — The dots are back

No migrations. No configuration changes. Frontend only — upgrading from 16.4.0 is
a single step.

**Your tiles show their recent history again.** Each monitored tile carries a row
of small dots — one per recent check, oldest on the left, green for a pass and red
for a fail. Hover any dot and it tells you exactly when that check ran and how it
went ("✗ Failed — Sep 21, 04:09"), so a red dot becomes a time you can match against
whatever you were doing.

If that sounds familiar, it should: this shipped in June and then quietly went
missing. Restoring the App Grid on 2 July replaced the page that drew the dots, and
nothing put them back. The 16.4.0 notes above describe "the little uptime strip on
each tile" — written three days ago, about something that had not been on a tile in
eleven weeks. It is there now, and there is a test that renders the real dashboard
and fails if it ever leaves again.

The dots appear at every tile size. The "75% / 20 checks" summary under them shows
in the Large layout, where there is room for it.

**"Recently opened" row.** The tiles you actually launch now collect in a compact
strip above the grid — up to eight, most recent first. It is per-browser and needs
no setup; open a few things and it appears. Each entry opens the same way its tile
does, whether that is a new tab, this tab, or the in-app window.

**No more theme flash on load.** If you use dark mode, opening homepad could show a
bright flash before the page settled — dark, then light, then dark again, in under
a second. The page now keeps the theme it painted with instead of second-guessing it
once your preferences arrive. The login screen follows your system theme again too.

## [16.4.0] — 2026-09-16 — Your own uptime display

No data loss; one automatic migration, additive (`users.show_uptime_display`).
Upgrading from 16.3.0 is a single step. Installs further back pick up the
intervening migrations too — see the 16.3.0 notes.

**The uptime display is now yours.** The little uptime strip on each tile used to
be all-or-nothing: an admin turned it on or off for everyone. Now each person
decides for their own dashboard, in **My settings**, next to "Show status bar".
Turning it off changes nothing for anyone else.

**Nothing changes when you upgrade.** Whatever the admin had set becomes every
existing person's starting value, so your dashboards look exactly as they did. If
the display was off for the household, it stays off for everyone until someone
turns their own back on.

**Admins keep a default.** The System panel row still exists, relabelled: it sets
what *new* accounts start with. Changing it does not reach into anyone's existing
choice — including your own.

## [16.3.0] — 2026-09-15 — Hide the status bar

**Upgrading from 16.2.0:** no data loss; one automatic migration, additive — a new
per-account setting (`users.show_health_bar`, defaulting to visible).

**Upgrading from below 16.2.0:** this is *not* a one-migration step. Installs that
never applied 16.2.0 pick up migrations 0013, 0014 and 0015 together. **0013 rewrites
every category's `grid_width`** from the old 1–8 tile-count scale into 12-column spans.
The original values are preserved in `grid_width_legacy`, so it is reversible — but the
matching frontend must be deployed alongside it. Running 0013 against a pre-16.2.0
frontend leaves every dashboard's tile layout visibly wrong, because the old frontend
reads the rewritten values on the old scale.

Deploy the API and web images as a pair, API first by seconds — not API first and web
later. Rollback note: once 0013 has run, apply `0013.down` before rolling back to a
pre-16.2.0 image; migration 0009 in those images is unguarded and re-adds the 1–8 CHECK
constraint on boot, which aborts once any category holds a 12 span.

**You can hide the status bar.** The health panel's coloured breakdown — how
many services are online, unmonitored and down — can now be turned off for your
account. The verdict stays: the panel still says "All systems operational" or
"3 services need attention", still shows the light, and still tells you when the
status was last read. Only the breakdown goes, and the panel shrinks to a single
line. If something is down you will still be told, every time — this setting
cannot hide an outage.

**The setting is yours, not everyone's.** It follows your account to every
device you sign in from and changes nothing for anyone else on this homepad.
Everyone sees the bar by default, so nothing changes until you turn it off.

**A new "My settings" menu.** Your avatar menu now has **My settings** under My
Dashboard, open to everyone rather than admins only. It holds the settings that
affect only your own dashboard. Admin settings are unchanged and still live
under Administration.

## [16.2.0] — 2026-09-13 — The rest of the v16 interface: 12-column groups, Retry now, settings in the UI

No data loss; one automatic migration (group widths, below). Everything the
16.0.0 notes listed as blocked is now built. Includes 16.1.1's star fix, which
was never tagged on its own.

**Group boxes snap to a 12-column grid.** A box's width is now a quarter, a
third, a half or the full row (¼ ⅓ ½ 1 in the edit-mode width picker) instead
of a count of tiles, and a row of boxes that adds up to twelve fills the frame
exactly — no dead space to the right, on any monitor. **Existing widths are
remapped once by the server** (1 → ¼, 2 → ⅓, 3 → ½, 4 → ½, 5 and up → full)
and the old values are kept in the database, so the change is reversible. If a
box looks wider or narrower than you had it, the picker sets it back in one tap.

**"Retry now" on a stale health panel.** When the panel has stood its verdict
down ("Status is N minutes old"), the button asks the server to re-check the
status source right away. It says plainly which of three things happened: fresh
evidence arrived (the panel recovers), the source could not be reached, or it
answered but had nothing newer. The age counter only resets on the first.

**Response times and "Slow" are real.** The compact and list tiles now show the
latest check's response time ("Online · 41 ms"), and a service that answers but
takes longer than a threshold reads **Slow** instead of Online, with the health
panel turning amber. The threshold defaults to one second and is set in the
admin System panel ("Mark a service Slow after … ms" — 0 turns it off); it
applies to the next check without a restart. Both were listed as blocked in
16.0.0: the API now returns response times and derives the Slow state.

**Your tile density follows your account.** Large / Compact / List is saved to
your account and applied on every device you sign in on; this device's last
choice still paints first so nothing flashes. (16.1.0 saved it per device only.)

**Also:** the setup page for connecting Gatus documents the Slow state, and the
release tooling that builds the versioned image was fixed — its first run, for
16.1.0, had failed on a changelog format mismatch. **Note on 16.1.0:** the
tagged 16.1.0 image was built after three of this release's features had landed
on main, so it contains more than its notes describe; production ran the exact
16.1.0 changelog content. 16.2.0 reconciles the two.

## [16.1.1] — 2026-09-13 — Compact tile: favourite star no longer sits on the status dot

Patch release, no data or API changes; safe in place.

**On a Compact tile, the favourite star stopped overlapping the status dot.** The
star and the right-rail status dot share the tile's top-right rail, and on a
236px-wide Compact tile the 34px star's painted disc overlapped the centred status
dot by 8px, so a favourited service showed the two marks sitting on top of each
other. The star is now 26×26 and pulled 2px into the corner in Compact, clearing
the dot by 2px while both stay on the one rail (star above dot). The invisible 44px
touch target is unchanged, so the star is no easier to miss. Large and List tiles
were never affected and are untouched.

## [16.1.0] — 2026-09-12 — Tile density: Large / Compact / List (v16)

The first piece of the v16 interface itself, and the one the 16.0.0 notes listed as
blocked. No data or API changes; the upgrade is safe in place.

**Your dashboard tiles can now be one of three shapes.** A switch in a new dashboard
header row — "Your dashboard" on the left, Large · Compact · List on the right —
picks between the tall name-only tile you have today (**Large**), a wider horizontal
tile with the icon on the left and a live status line under the name (**Compact**),
and a single full-width column of short rows (**List**). It is a proper radio group:
the active choice is filled and marked for screen readers rather than signalled by
colour alone, and arrow keys move between the options.

**Compact is the new default, so an existing dashboard will look different after
this upgrade.** Nothing is lost and no tile changes what it does — pick Large from
the switch to get the previous layout back, and that choice sticks.

**Compact and List tiles say how each service is doing without being clicked.** A
status line under the name reads `Online`, `Slow`, `Offline`, `Not monitored` or
`Unknown`, and the status dot sits on a fixed right rail so that down a column the
dots line up and the grid scans as a column of dots. An `Offline` service also shows
how long it has been down — "Offline · 6 min" — derived from its existing check
history. Large tiles are untouched: same vertical card, same top-left dot, no status
line.

**The response time is not on that line yet.** The 16.0.0 notes named this as the
blocker and it is still real: `GET /api/services` does not return a per-service
response time. Rather than invent one, the line shows the state word alone and
appends a latency ("Online · 41 ms") only once the API actually carries the value.
There is no placeholder and no fabricated number. When the backend starts returning
`responseTimeMs`, the latency appears with no further frontend change.

**Your density choice is saved per device, not per account.** A 4K monitor and a
phone can sit on different densities for the same login. This *diverges from the
recorded decision* for this question, which called for a per-user server-side
preference; building it per-device meant the feature did not have to wait on a
backend field and a migration. `specs/SPEC-tile-density.md` §2 records the
divergence and what switching to the server-side model would take.

**Also in this release:** homepad now cuts its own releases — pushing a `vX.Y.Z` tag
builds the versioned image, checks that the tag, `CHANGELOG.md` and `package.json`
agree before building anything, and creates the release entry. Two design documents
that had been sitting unmerged since July — Kare's login glass restyle and the v23
design section — are now recorded in the repo.

### What is *still* not in this release

- **Per-service response times** on the status line — needs the API field above.
- **The "retry now" action** on a stale health panel — needs a backend endpoint that
  can prod the status poller.
- **Density synced to your account** — needs the per-user preference field.
- **The twelve-column group grid** — needs a migration, and three of the eight
  existing width values have no exact equivalent in the new model.

## [16.0.0] — 2026-09-12 — Honest health reporting, release awareness (v16 foundation)

Major version, no data or API changes. Nothing here breaks an existing install —
the major bump marks the start of the v16 UI line, whose design record landed in
this release. **Most of the v16 interface itself is not built yet** (see "What is
not in this release" below); what ships now is the foundation plus two
user-visible features that had accumulated on `main` without a release.

**The health panel stops claiming things it cannot know.** Previously, a dashboard
where no service had monitoring configured showed a green light and the words
"All systems operational" — a verdict over zero evidence, and the first thing a
fresh install saw. It now reads "Status is not being checked" behind a neutral
light, names the service count, and says plainly that tiles will still launch but
cannot report. The meter is hidden, because every mark on it would be grey. You
can dismiss the notice; the panel stays honest afterwards rather than reverting to
a green all-clear.

**The dashboard tells you when a new release is live.** If an update ships while a
tab is open, a quiet pill appears in the bottom-left — "homepad vX.Y.Z is
available" — with a Refresh button. Dismissable, and it only returns if another
release ships. Aimed at wall-mounted or always-open dashboards that used to run
stale builds for days.

**Also in this release:** services can now be deleted from the shared catalog
(admin-only, confirmed first, and it removes the service for everyone); the
security headers the app is served with are stricter; and the in-app changelog now
colours every entry chip correctly — five older entries used type slugs the chip
table did not recognise and had been rendering grey.

**Under the hood**, with no user-visible effect: the source tree moved to shallow
feature folders, the nine overlay surfaces now share one modal shell, ESLint runs
for real in CI, the unit suite is no longer duplicated across pipeline stages, and
the local test suite runs again on Node 26 (a native storage global was shadowing
the one the tests rely on).

### What is *not* in this release

The v16 UI artboards and the spec review against them are documented here, and ten
open product questions were resolved. But the interface changes themselves are
blocked and deliberately unbuilt:

- **Wider tiles with a status line** ("Online · 41 ms") need a response-time field
  that `GET /api/services` does not currently return. The API carries only whether
  each check succeeded and when.
- **The "retry now" action** on a stale health panel needs a backend endpoint that
  can prod the status poller. A client-side refetch would just redisplay the same
  stale data.
- **Density switching** needs a per-user preference field.
- **The twelve-column group grid** needs a migration, and three of the eight
  existing width values have no exact equivalent in the new model.

## [15.6.0] — 2026-07-26 — Tile drag-and-drop reorder in edit mode (v28)

Within-box tile reorder in the App Grid's "Edit dashboard" mode (SPEC-v28-tile-drag-reorder,
closes #393). Frontend-only — reuses the existing `PUT /api/layout` per-user
ordering contract; no API, DB, or dependency changes.

- **Drag grip per tile.** In edit mode each tile grows a dedicated drag grip — a
  real `<button>` in the bottom-left corner (the braille `⠿` glyph, mirroring the
  bottom-right pencil), the *sole* drag origin so navigating vs. reordering never
  collide. Absent from the DOM entirely outside edit mode. 44×44 hit target via a
  transparent `::before`, glyph fixed at 34×34 (no layout shift). Colours are the
  slate pair swapped by theme for ≥3:1 on the composited glass in both themes
  (Kare §8.7) — no new design tokens.
- **Within-box only.** Each box wraps its tile grid in its own dnd-kit
  `DndContext`, so a drop cannot cross a box boundary — the isolation is
  structural, not guard logic. To move a tile to a different box, use its pencil.
- **Keyboard + touch.** Tab to a grip, Space/Enter to pick up, arrow keys to move
  one slot, Space/Enter to drop, Escape to cancel — with `aria-live` position
  announcements through the shared announce region. Touch lifts on a 200ms
  long-press. Same sensor recipe as the shipped box reorder.
- **Optimistic + reduced-motion.** The new order shows immediately on drop and
  persists via `PUT /api/layout` (the whole ordered id list); a failed save
  reverts the order and shows an error toast. Under `prefers-reduced-motion` the
  lift drops its scale animation but keeps the static elevation + accent cues.

## [15.5.0] — 2026-07-18 — One-command self-host (`docker compose up`)

Packaging, no app/UI change. Closes the market-assessment self-host gap (R-2)
and powers the gethomepad.dev "self-host" CTA: a fresh clone can stand up the
entire stack — frontend, Go API, Postgres, and a Gatus status source — with
`docker compose up --build`.

- **`compose.yaml`.** Full stack, all from public images or repo Dockerfiles (no
  private registry refs): `web` (built from this repo's
  `Dockerfile`, nginx serving the SPA), `api` (built from the `homepad-api`
  repo, migrates on boot), `postgres:16-alpine`, and `gatus`. `web` is published
  on `http://localhost:8080`.
- **`.env.example`.** Every knob with dev defaults + clear placeholders:
  `POSTGRES_PASSWORD`, `DATABASE_URL` (assembled), `SESSION_SECRET`,
  `HOMEPAD_REGISTRATION`, `GATUS_BASE_URL`, and the optional `OIDC_*` block —
  Homepad runs on local accounts with `OIDC_ENABLED=false`.
- **Web `/api` proxy.** `deploy/compose/nginx.conf` mirrors the platform
  `homepad-web-nginx` ConfigMap so the web container proxies `/api` → `api:8080`
  (prod does this at the ingress, so the image's own `nginx.conf` omits it).
- **Gatus config.** `deploy/compose/gatus.yaml` ships two internal example
  endpoints so the dashboard status tiles have data out of the box.
- **Healthchecks + ordering.** `pg_isready` on Postgres; an end-to-end wget on
  `web` that proxies through to the api (so `web` only reports healthy once
  web + proxy + api + db are all serving); `api` waits for Postgres healthy.
- **README.** New "Self-hosting with Docker Compose" section — prerequisites,
  first-login/admin note, persistence, and how to enable OIDC.

Notes for reviewers: (1) `COOKIE_SECURE` defaults to `false` in `.env.example`
because the api defaults it to `true` (prod is behind TLS) and a Secure cookie
is dropped over plain-HTTP localhost. (2) There is no separate homepad `/data`
volume — all persistent state lives in Postgres (`homepad_pg`); the api/web
containers are stateless. (3) The `api` service has no container healthcheck:
its image is distroless/static (no shell) so it can't self-probe; the `web`
healthcheck gates the whole chain instead.

## [15.4.2] — 2026-07-18 — Health Summary card edge-alignment fix

Patch, one-line TSX (`src/StatusBar.tsx`), no data/API/CSS/markup changes.
Kare's live-measured design fix for the v15 Health Summary card (#386):

- **Alignment.** The Health Summary glass card (`.health`) sat inset ~12px per
  side relative to the App Grid and header below it, so the stacked cards didn't
  form a clean vertical column. Root cause: the StatusBar wrapper wrapped the
  shared `CONTENT_WIDTH` frame in a stray `px-3` (12px) on top of the frame's own
  `px-4` (16px) → a 28px health inset vs the 16px used by the header
  (`AppHeader.tsx`) and grid (`App.tsx`), which use `CONTENT_WIDTH` directly.
  Dropping the `px-3` makes the wrapper structurally identical to the header, so
  health, header, and grid share one inset at every viewport. Measured at 646px
  (light + dark): health card `16 / 630 / 614`, pixel-identical to the app grid.
  `relative` (peek-dropdown positioning) and `pt-3` (top spacing) are preserved;
  the dropdown is absolute-positioned and unaffected.

## [15.4.1] — 2026-07-18 — Status Summary stat-box alignment & contrast fix

Patch, CSS-only (`src/index.css`), no data/API/markup changes. Kare's live-
measured design fix for the v15 health summary at 646px (Caleb's prod phone
width), light + dark (#384):

- **Alignment.** The two quick-peek stat boxes (`.health-chips`) were
  content-width flex items floating at the left over a full-width meter — the
  `46 UP` box was 64px, `3 NOT MONITORED` was 143px, and neither edge aligned to
  the other or to the uptime bar (314px of dead space to the right). They now lay
  out as an equal-column grid (`grid-auto-columns: minmax(0, 1fr)`) so both boxes
  are equal width and their outer edges sit flush with the meter (49 / 582 →
  261px each). The old flex-end row and its `@media(max-width:720px)`
  flex-start override are removed.
- **Fill/edge.** The light box fill (`--v-chip`) was byte-identical to the panel
  (`--v-glass`) at 1.03:1 — the box was invisible. Light chips now get an ink
  hairline border (`rgba(20,23,30,0.12)`) plus a soft lift; the dark fill is
  raised `0.06 → 0.10` so the box separates from the panel there too.
- **Green.** The `UP` number used the fill-grade success token `--v-up` (3.39:1
  as text on the light chip); it now uses the text-grade `--v-up-strong`
  (5.35:1). No-op in dark, where the two tokens are identical.

(Finding 3 from the rec — the tile/sparkline `emerald-500` vs `--v-up`
design-system reconciliation — is a separate, larger task and is out of scope
here.)

## [15.4.0] — 2026-07-17 — Login/sign-in glass restyle (v27)

Minor feature, no data or API changes. The sign-in screen — the one screen you
see before the glass dashboard, and the last one still on the old flat palette —
is re-skinned onto the v15 glass design system. The card is now a frosted glass
panel floating on the same accent-blob atmosphere as the dashboard, the harsh
pure-white input boxes become soft tinted glass fields, and the primary button
uses the app's solid accent color.

Accessibility: in dark mode five text elements (the field labels, the PocketID
label, the subtitle, the secondary link and the "or" divider) were inheriting
light-mode colors on the dark card and failing WCAG AA — some as low as 1.73:1.
All five now read from the mode-aware glass tokens and clear AA in both light and
dark. The sign-in error message moves to the glass "down" color, measured on the
real glass card at **4.72:1 (dark)** and **4.59:1 (light)** — both clear of the
4.5:1 floor. (Measured on the composited card surface, not on white: the card's
light-mode frost was tuned up until every text element cleared AA there.)

Also in this release: password-manager autofill no longer paints a harsh
white/yellow box over the glass field; the card has a solid fallback and
`-webkit-backdrop-filter` so it never renders invisible on older iPad Safari;
the "Log in with PocketID" button now shows a "Signing in…" state that resets
itself after 30 seconds with a retry hint if the redirect stalls (e.g. during a
PocketBase restart) instead of spinning forever; a faint version footer shows
which build you're signing in to; and the secondary action now reads "Create
account". Touch targets stay ≥44px throughout.

## [15.3.0] — 2026-07-15 — Admin env-config viewer (v26)

Minor feature, fully backward-compatible. Admins get a read-only **Environment
Configuration** list in the Admin Panel → **System** section, below the "Show
uptime display" toggle. It surfaces the server's runtime env vars — the Gatus
base URL, cookie/port settings, registration mode, and the full OIDC setup —
each row showing a friendly label plus the exact env-var name (mono sub-label),
grouped into **Server** and **Identity (OIDC)**. Unset vars render as an em-dash
with an accessible "not set". This closes the v25 gap: admins now have an in-UI
way to confirm the `GATUS_BASE_URL` the poller composes tile health checks
against, without SSHing into the cluster.

The values come from a new admin-only endpoint **`GET /api/admin/env-config`**
(homepad-api, shipped at the same 15.3.0). The endpoint returns an **explicit
allowlist** of 10 non-sensitive keys — a security-by-construction choice: a new
env var is invisible until deliberately added to the list, so secrets like
`DATABASE_URL` and `OIDC_CLIENT_SECRET` are **absent** (not redacted) from the
response. Unauthenticated callers get 401; non-admins get 403.

This phase is **read-only** — editing config from the UI is a deliberate future
phase. Also folds in two accessibility contrast fixes to the System panel: the
light-mode `[env]` badge grey and the dark-mode error text.

**Deploy note:** this release changes **both** `homepad` and `homepad-api`; both
images ship 15.3.0 and must be rolled together (two-image deploy).

## [15.2.0] — 2026-07-15 — Gatus endpoint key on the tile editor

Minor feature, fully backward-compatible. An admin can now set a tile's health
monitoring **directly from the tile edit modal** — no more visiting the Settings
"Add / Edit app" form. Opening a tile's pencil in edit mode reveals a new
**"Gatus endpoint key"** field below Description: type the endpoint slug from
your Gatus config (its `group_name`, e.g. `kube_plex`) and save, and the tile's
health meter starts resolving to online (green) / offline (red) on the next poll
tick. Leave it blank to disable monitoring (the tile reverts to gray
not-monitored). A mismatched or unknown key resolves to **unknown on the tile**,
never a modal error — there's no client-side format validation, only a trim.

Additive and non-breaking: the `services.gatus_key` column already existed and
the PATCH API already accepted it. This release exposes the slug on the service
**read model** (both the homepad-api response and the SPA `Service` type) so the
modal can prefill the current key, and adds the admin-only field to the modal
following the v21–v23 pattern (prefill → dirty-track → PATCH on save). The
existing ServiceForm "Gatus key" field is unchanged. `GATUS_BASE_URL` stays an
operator env var (never exposed in any admin UI); all tiles share one Gatus
instance.

> **Ships with homepad-api.** This SPA release pairs with the homepad-api change
> that returns `gatus_key` on the read model — **roll both images at 15.2.0
> together** (the field prefills from that response).

### Added

- A **"Gatus endpoint key"** admin-only text field in the TileEditModal, below
  Description: prefills from `service.gatus_key`, dirty-tracks, and PATCHes the
  trimmed slug on save (blank clears monitoring). No format validation; a wrong
  key resolves to UNKNOWN on the tile, not a modal error
  (SPEC-v25-gatus-key-tile-health).

### Changed

- The service **read model** (`GET /api/services`, SPA `Service` type) now
  carries `gatus_key` (the slug when monitored, `""` when not) so the tile editor
  can prefill it.
- The modal input `::placeholder` colour is pinned to an AA-contrast token
  (fixing the new Gatus-key placeholder and the pre-existing URL-fallback
  placeholder in one rule).

## [15.1.0] — 2026-07-14 — health-meter status banding

Minor enhancement, fully backward-compatible. The system health panel's
per-service meter now **groups its ticks into three contiguous status bands**,
healthy-first: all online (green) first, then not-monitored (gray), then
offline (red). Previously ticks followed tile-layout order and interleaved the
three colours, so the meter told you individual positions but not the
*distribution*; banded, it reads "mostly green, a sliver of gray, nothing red"
at a glance, and the legend swatches now map onto contiguous meter regions.

Within each band the meter preserves your tile-layout order, so ticks don't jump
around on a refresh — only their band changes when a service's status changes.
Degraded services fold into the red band (no separate amber band), matching the
offline count chip and the quick-peek popover. The meter stays decorative
(`aria-hidden`); the count chips remain the accessible numbers. Nothing else in
the panel changes — LED, headline, chips, legend and the quick-peek popover are
untouched.

### Changed

- The health-panel meter renders its ticks in three status bands
  (green → gray → red) instead of tile-layout order (SPEC-v24-health-meter-banding).

## [15.0.0] — 2026-07-14 — homepad v15: the glass redesign

Major visual release. A full **glass-morphism reskin** of the whole dashboard —
new design system, same app. This is a REPLACE of how homepad *looks*, not what
it does: every v14 feature (service tiles + 5 monitoring states, the uptime
lines, favourite/remove, admin Edit Dashboard, the ⌘K command launcher, the
alert bell, the user profile menu, the version badge + changelog) is preserved
and works exactly as before. Built to Kare's v15 design-system spec.

### Added

- **Frosted-glass design language.** Panels, tiles, the command palette and the
  top bar are now translucent glass over a soft, accent-tinted ambient field —
  rounded corners (24/18/12), layered shadows and a subtle backdrop blur. Dark
  mode stays the default; full light mode is included.
- **A health summary panel.** The old status strip is replaced by a headline
  verdict — “All systems operational” / “N systems need attention” / “Checking
  services…” — alongside online / not-monitored / offline count chips and a
  per-service status meter. It reads the same live data and keeps the click-to-
  peek popover for each bucket.
- **Two more accent colours (8 total).** The accent picker (still under your
  profile’s Appearance section, unchanged) now offers blue · teal · green ·
  yellow · orange · red · pink · purple. Existing indigo/violet choices map to
  purple automatically; the default is now blue.

### Changed

- **Every surface restyled to the glass system** — top bar (now a floating
  pill), service tiles, section headers (with a per-group status count), the ⌘K
  launcher and the profile menu. No layout data, routing or behaviour changed.
- **Accessibility corrections folded in** (Kare §9 / #348): idle tiles are dimmed
  with AA-passing tokens instead of a blanket opacity, the offline count colours
  its number when it matters, and touch targets stay ≥44px.

## [14.0.2] — 2026-07-12 — Fix: overlay launch type no longer reverts on reload

Patch fix for #342.
Setting a tile's launch type to **Inline overlay** (the "overlay" behaviour) could
appear to save and then revert on the next page reload.

### Fixed

- **Tile Edit — launch type reflects what was persisted (#342).** After Save, the
  inline tile update now mirrors the `click_action` the **server** returned rather
  than the optimistic local selection. If a backend silently drops the value (for
  example one that predates the `click_action` column / migration 0011), the tile
  now shows the un-persisted value immediately instead of a false "saved" that
  reverts on reload. The end-to-end persistence contract itself is unchanged and
  correct on `main`; a companion round-trip test in `homepad-api` (all launch-type
  enum values survive a re-fetch) guards it against regression.

## [14.0.1] — 2026-07-11 — Optimize: code-split on-demand overlays

Performance-only pass (ADD `optimize`). No functional or visual change a user
would notice; every existing test still passes. The admin Settings panel, the
app Library, the custom-app form, the per-tile Edit modal, and the inline iframe
overlay are now lazily loaded (`React.lazy` + `Suspense`), moving them out of the
initial JS bundle into their own on-demand chunks fetched when the surface opens.

### Changed

- **Initial JS bundle trimmed ~7%** — `index-*.js` went from 304.72 kB (gzip
  94.58 kB) to 273.58 kB (gzip 87.91 kB). Five on-demand overlays now load as
  separate async chunks (SettingsPanel, TileEditModal, LibraryBrowse,
  ServiceForm, IframeOverlay; ~10.5 kB gzip total), fetched only when opened.
  The rendered DOM/CSS of each overlay is unchanged — only load timing shifts.

## [14.0.0] — 2026-07-10 — Per-Tile Click Action (v23)

Adds a per-tile choice of how a tile's URL opens — **New tab** (the existing
default), **Same tab**, or an in-app **Inline overlay** (iframe) — set from the
tile's Edit window in Edit-dashboard mode (spec
`specs/SPEC-tile-click-action-20260710.md` §4–§5). Frontend-only; the
`clickAction` field rides the existing create/PATCH service body and defaults to
`new_tab`, so every pre-migration tile is unchanged (AC-014). Companion backend:
`Code/homepad-api#47`.

### Added

- **Per-tile "Click action" setting (`new_tab` | `same_tab` | `iframe`).** In the
  `TileEditModal`, admins pick how the tile opens; the field is optional and reads
  as `new_tab` when absent.
- **`IframeOverlay` inline embed.** The `iframe` action opens the service in a
  sandboxed backdrop modal (service-title header, loading spinner, Esc / backdrop /
  ✕ dismiss, focus management). A 5s blocked-embed fallback surfaces an "Open in
  new tab" panel for sites that refuse framing (X-Frame-Options/CSP), since those
  blocks fire no reliable event (§5.5). Right-click still works — `href` is retained.

### Changed

- **`ToolLink` routing** branches on `clickAction`: `new_tab` →
  `target=_blank rel="noreferrer noopener"`; `same_tab` → same-tab navigation;
  `iframe` → intercepts the click to open the overlay.

### Notes

- Major bump (13.x → 14.0.0) marks the click-action milestone; the change itself
  is additive and backward-compatible (unset tiles behave exactly as before).

## [13.11.0] — 2026-07-05 — Icon Light/Dark Tabs (v22)

Reorganises the v21 `TileEditModal` icon section into a two-tab ARIA tablist —
**Light Mode** (default) and **Dark Mode** — so an admin can set a distinct icon
per theme without the flat panel's clutter (spec
`specs/v22-icon-light-dark-tabs.md`). A **pure front-end reorganisation**: the
backend already stores two independent icon blobs keyed by `(service_id,
variant)` with variant-specific upload/delete endpoints, so there is **no schema
change and no migration**. Frontend-only — only the `homepad` image rebuilds.

### Added

- **Two-tab icon section (§5, §8.1).** The flat icon panel becomes a segmented
  control that is a WAI-ARIA `tablist` — "Light Mode" (index 0, always default on
  open, AC-001/AC-007) + "Dark Mode". Each tab has its own preview, **Upload
  PNG**, **Fetch from URL**, and **Remove**, operating independently on that
  variant (AC-002/AC-003). Roles are independent of the segmented visual
  treatment; automatic-activation with **← / → arrow-key nav** that wraps both
  ways and moves focus to the newly active tab (AC-009).
- **Honest per-tab preview states (§8.3).** A tab with no PNG of its own renders
  the resolved fallback (other variant or URL) at reduced emphasis with an inline
  note (*"No dark PNG — showing the light icon."*); a truly empty variant shows an
  explicit dashed **"No icon set"** box plus the initials-badge consequence hint,
  never a bare badge that reads as "configured". Preview `<img>` carries a
  variant-specific `alt` (§8.2).
- **`both modes` scope pill (§8.4).** The shared `services.icon` URL field is
  relabelled **"URL fallback"** with an accent-outline `both modes` pill and sits
  **below the tabpanel behind a divider** — it applies to both themes (one shared
  column), made explicit so it doesn't read as tab-scoped (AC-005).

### Changed

- **Remove is now per-tab and non-destructive (§5.2, AC-004).** "Remove
  [light/dark] icon" deletes only the active tab's variant via an inline,
  variant-specific confirm (Keep focused as the safe default, §8.5) — it no longer
  clears the other variant or the URL, unlike the v21 flat-panel Remove.
- **Fetch-favicon carries the active variant (§6.4/§8.6).** The front-end now
  sends `POST /api/services/{id}/fetch-icon?variant=light|dark`. **Note:** storing
  the fetched icon under the *dark* variant depends on a companion `homepad-api`
  change to honour the `variant` param; a pre-v22 backend defaults to `light`
  (backward-compatible). The Light-tab fetch works against the current backend.

### Unchanged

- Save/Cancel, discard confirm, focus trap, and all other modal fields are
  inherited from v21 verbatim (AC-013). No `iconSrc()` precedence change — the tab
  UI only makes the existing dark variant easier to set (AC-012).

## [13.10.0] — 2026-07-05 — Tile Edit Modal (v21)

Per-tile editing from the dashboard (spec `specs/v21-tile-edit-modal.md`). An
admin in edit mode gets a pencil affordance on every App Grid tile that opens a
`TileEditModal` for that tile's **shared-catalog** entry (Option A — admin edits
the shared catalog; visible to all users). Touches both `homepad` (this repo)
and `homepad-api` (fetch-favicon endpoint) — both images rebuild.

### Added

- **Per-tile pencil edit affordance (§5, §8.1).** `AppGrid` `ToolLink` renders a
  bottom-right pencil **only** for an admin in edit mode (absent from the DOM
  otherwise — AC-001), a sibling of the tile `<a>` like the ★. 34×34 accent glyph
  + a transparent centered `.app-grid-tool-edit::before` at 44×44 (the v20 ★
  pattern — zero layout shift), theme-aware indigo, `aria-label="Edit <name>"`,
  `touch-action: manipulation`. Editable tiles gain a 2px inset accent ring.
- **`TileEditModal` (§6, §8.2–8.6).** Fields in Kare's order — Title, URL,
  Category, a grouped **icon compound panel**, Description. The icon panel has a
  64px live preview, Upload (light) + Dark-variant + URL-gated **Fetch from URL**,
  an Icon URL field, and Remove — with a local upload/fetch busy state. Save is a
  **single PATCH** (text fields + category) that updates the tile inline and
  toasts "Tile updated."; errors keep the modal open with values intact
  (AC-004…AC-015). Discard is an **inline in-modal confirm**, never
  `window.confirm()` (which would break the focus trap). Full WAI-ARIA dialog:
  `role="dialog"`, `aria-modal`, `aria-labelledby`, focus-on-Title, Tab focus
  trap, Esc / backdrop close, focus return to the pencil.
- **Backend `POST /api/services/{id}/fetch-icon` (homepad-api, §7.4).**
  Admin-only; downloads the favicon from the service's registered URL (HTML
  `<link rel="icon">` sniff → `{origin}/favicon.ico` fallback) and stores a valid
  PNG as the light variant. Clean 422 on any failure, existing icon untouched.

### Notes

- All modal controls are ≥44×44 (inputs, textarea ≥76) and clear the 4.5:1 /
  3:1 contrast floors in light **and** dark (§8.6, measured). Three forced
  dark-mode token decisions are baked in: the primary CTA stays indigo-600 +
  white in both themes, accent is theme-aware indigo-600/indigo-400, and the
  control border is theme-aware `#8c8c8c`/`#808080`.
- The **backend admin gate** the spec §7.3 calls a prerequisite (403 for
  non-admin on `PATCH /api/services/{id}` and the icon endpoints — AC-016) was
  **already shipped in #34** and is green on `main`; no gate change was needed.
  fetch-icon reuses the same `requireAdmin` gate.

## [13.9.0] — 2026-07-05 — Favorite ★ Touch Target & Contrast Fix (v20)

Fixes two pre-existing design-system floors on the per-tile ★ favorite toggle
(`data-testid="tile-favorite"`) at 768px (iPad), both introduced with the App
Grid in #240 and tracked in #255. Frontend only — `src/index.css`, no API
changes.

### Fixed

- **★ favorite hit area lifted 34×34 → 44×44 (DESIGN-SYSTEM §9.3).** A
  transparent, centered `.app-grid-tool-fav::before` extends only the invisible
  hit area to 44×44px; the painted 34×34 button, glyph position (0px delta),
  hover pill, and focus ring are all unchanged. Added `touch-action:
  manipulation` so a corner tap fires without the 300ms double-tap-zoom delay
  (#255).
- **Default ☆ light-mode contrast raised 2.56:1 → 4.76:1 (DESIGN-SYSTEM §1.1).**
  The resting unfavorited ☆ moved slate-400 (`#94a3b8`, 2.56:1 on the white
  tile — below the ≥3:1 non-text floor) to slate-500 (`#64748b`, 4.76:1),
  unifying the resting-star color with dark mode. Opacity (0.5), the favorited
  amber ★, hover, and the focus ring are unchanged (#255).

## [13.8.0] — 2026-07-05 — A11y & Touch-Target Hardening Pass (v19)

An accessibility and touch-target hardening pass over the shared-catalog UI. No
new features: it restores a banner that regressed in the Catalog→AppGrid
migration, fixes a WCAG AA contrast failure and stale non-admin copy, and
verifies-and-measures the existing 44px touch targets and text contrast across
the UI at 768px (light and dark) with the browser gate — no regressions found.

### Changed

- **Non-admin UserMenu note now uses shared-catalog language.** The account
  menu's note for non-admins dropped the stale "personal dashboard" copy in
  favor of shared-catalog wording ("These tiles and categories are the shared
  homelab catalog…"), matching the app's actual multi-user model (#265).

### Fixed

- **Restored the shared-catalog edit-mode banner.** The "Editing the shared
  catalog — changes affect all users" banner had gone missing from the live app
  after the Catalog→AppGrid migration; it is restored at the App level, above
  the grid (#277).
- **Dark-mode edit-banner label contrast raised to 9.03:1.** The banner label
  measured only 2.86:1 in dark mode (indigo-600 on the near-black banner
  ground), failing WCAG AA for its 11px bold text; lifted to indigo-300 for
  9.03:1 (#163).
- **AC-004 browser-gate race.** The a11y/touch gate now awaits the OIDC "or"
  divider before measuring its contrast, fixing an intermittent measurement race
  (#300).

## [13.5.0] — 2026-07-04 — Uptime display toggle (cap6-uptime-display-toggle)

A global admin System setting that hides the per-tile uptime figures across the
app grid without touching Gatus monitoring. Default ON (opt-out): existing
dashboards are unchanged until an admin turns it off. Frontend gates the render;
the backend persists the choice so no redeploy is needed.

### Added

- **"Show uptime display" toggle (admin, System settings).** A writable pill
  switch above the read-only OIDC / self-registration rows. Auto-saves on toggle
  with an inline "Saved ✓" confirmation and an error-revert path; admin-only.
- **`system_settings` store + endpoints.** Public `GET /api/system/config`
  (defaults ON when no row exists) and admin-only `PATCH /api/admin/settings`
  (singleton upsert, partial-patch merge). New migration `0010_system_settings`.

### Changed

- The app grid's per-tile 24h/7d/30d uptime line is now gated by the new setting.
  When OFF the line is omitted with no layout gap; the status pip and the status
  bar are unaffected. Render-gate only — the API still serves uptime data (D2).
- The System settings note no longer declares the whole section read-only; the
  per-row `[env]` badge now carries the read-only signal (D6).

## [13.4.0] — 2026-07-03 — Glass v2 + ROYGBIV accent preference (SPEC-glass-v2-accent)

The glass finally has something to blur, and users pick the hue. Frontend only.

### Added

- **Accent color preference (ROYGBIV).** A new picker in the user menu's
  Appearance section (under the theme control): Red / Orange / Yellow / Green /
  Blue / Indigo / Violet, each re-huing the dashboard's ambient backdrop blobs
  via `--accent-1`/`--accent-2` CSS vars. Indigo is the default and is
  byte-identical to the brand indigo/purple atmosphere. Client-only
  (localStorage `homepad.accent`, applied at boot from `main.tsx`); the accent
  drives AMBIENT color only — never a text/icon/ring token, so it cannot move
  any WCAG contrast. Swatches are ≥44px hit areas; selection is announced
  (aria-pressed) and drawn (ring + checkmark), never color alone.

### Changed

- **Backdrop atmosphere (`.app-surface`).** v1 anchored both color blobs at the
  page's top corners, so everything below the first screenful sat on a flat
  gradient and the boxes' backdrop-filter had nothing to blur — glass read as a
  solid slab. v2 distributes two more accent blobs down the page and lays a
  tiled SVG feTurbulence grain (~3%) on top to stop gradient banding on large
  monitors. All blob alphas ≤0.14 — contrast floors unchanged.
- **Glass material (`.app-grid-box`).** `blur(10px)` → `blur(14px)
  saturate(1.5)` (color through the glass reads richer, not grayer); glass
  alpha 0.72→0.65 light / 0.68→0.60 dark; plus a 1px top-edge bevel highlight
  as a second inset shadow. The structural 1px ring and the content-box width
  math (AC-004–008) are untouched. Worst-case composited titles still measure
  ~16:1.
- **Reduced transparency respected.** Under `prefers-reduced-transparency:
  reduce`, boxes go near-solid with no backdrop-filter.

## [13.3.0] — 2026-07-03 — Ultra-wide fluid content frame (SPEC-ultrawide-fluid-frame, pane-fill Phase 1b)

The dashboard now uses big monitors instead of floating as a fixed 1536px island.
Frontend only — one token + its JS mirror + one media-scoped rule.

### Changed

- **`CONTENT_WIDTH` is fluid above ~1670px viewports:** `max-w-[1536px]` →
  `max-w-[max(1536px,92vw)]` (`src/layout.ts`). The shipped 1536px cap holds as a
  floor through standard desktops (everything ≤1670px is byte-identical), then
  the frame grows as 92vw — a 4vw margin per side. 1920 → ~1766px frame,
  2560 → ~2355px, 3840 (4K) → ~3533px instead of 1536px with ~60% dead margin.
  Header, StatusBar, and grid all ride the one token, so the layers stay
  edge-aligned (#196 AC-009). The pane-fill grow model (Phase 1 R3/R4) fills the
  wider rows; tiles stay exactly 190px (R2, Caleb's invariant).
- **R4 lone-box bin-pack reads the fluid frame:** new `frameContentPx(vw)` in
  `src/appGrid.ts` mirrors the CSS token (was a hardcoded 1536 in AppGrid.tsx);
  `ultrawide-frame.test.ts` locks the CSS/JS pairing, seam continuity at the
  ~1670px crossover, and monotonicity (no #194-style inversion anywhere).
- **R3's residual rule implemented (fluid band only):** when every box in a row
  is already at its content-max and row space remains (few apps on a very wide
  monitor), the packed cluster now CENTERS — `justify-content: center` on
  `.app-grid` inside `@media (min-width: 1671px)`. Below the crossover the base
  rule is untouched.

### QA

- Browser gate extended: the pane-fill dead-space spec now gates 1920/2560/3840
  and asserts the frame itself is fluid; new cluster-centering spec at 3840.
  All 21 gate specs green on the built app in real Chromium.

## [13.2.0] — 2026-07-03 — Pane-fill Phase 1: category boxes fill row dead-space (SPEC-pane-fill-reflow)

Wide-viewport polish for the App Grid: category boxes now **flex-grow above their
`--w` / `grid_width` floor** to consume the leftover slack in a row, so a partly
filled row no longer leaves a band of dead space to the right. The configured
width becomes a **minimum** (floor), not a fixed size — boxes never shrink below
it, they only grow to share the remaining row width. **Frontend only**, and
**additive on top of the App Grid** (v13.0.0) — no layout regression, no API or
backend change, no data migration.

Live in prod and Caleb-approved (2026-07-03). This release carries **only** the
pane-fill layout; the long-window uptime line (24h/7d/30d) is **not** part of this
prod release — its backend was never verified and it ships separately once
confirmed.

### Changed

- **Category boxes grow to fill the row.** `.app-grid-box` changed from a fixed
  `width` to `flex-grow: 1` with the configured width kept as the `min-width`
  floor and a `max-width` cap, so boxes expand to absorb row dead-space instead
  of leaving a gap on the right at wide viewports (1440 / 1920 / 2560). Tiles and
  the App Grid tile sizing are unchanged; a lone box on its own row fills to the
  full content width.

## [13.1.0] — 2026-07-02 — Per-tile status dot on the App Grid (SPEC-242)

Restores the live per-service health indicator on every App Grid tool tile (it
was present on the outgoing v14 floating-panel layout but absent from the App Grid
tile). Frontend only — the status comes from `service.status` on the existing
`GET /api/services` via `ServicesContext`; no new endpoint, no backend change.

### Added

- **Per-tile status dot.** Each tool tile now shows a 9px status pip in its
  **top-left** corner (deliberately mirroring the favorite ★ at top-right so the
  two never collide). Five states, each with an accessible label (`role="img"` +
  `aria-label="status: …"` + hover `title`):
  - **UP** green, **DOWN** red, **DEGRADED** amber — each with a state-coloured glow.
  - **UNKNOWN** neutral grey, ring only, **no** alarm glow (it's monitoring-infra
    noise, not a service failure).
  - **NOT_MONITORED** a dashed hollow ring, no glow — the one non-solid shape, so a
    colour-blind user can still tell it apart (absence of monitoring, not an error).
- A mandatory 1px definition ring on the solid dots so the emerald/amber/neutral
  fills meet the WCAG-AA 3:1 non-text-contrast floor against the near-white tile.
- A single-shot pulse when a tile's status changes on a live poll; it plays only
  on the tile that changed and is skipped entirely under `prefers-reduced-motion`.

The indicator is absolutely positioned with `pointer-events: none`, so it adds
**zero** layout impact — the fixed 120px tile height is unchanged and a tap on the
tile always hits the app link.

## [13.0.0] — 2026-07-02 — App Grid fixed-width tile layout (SPEC-app-grid Amendment A1)

Opens the v13 major line (panel customization). Corrects the App Grid's 1fr layout
regression so a tool tile is the **same fixed width in every box**.

### Changed

- **App Grid is now a fixed-width tile layout (Amendment A1).** Previously each box
  was a span of a `repeat(6, 1fr)` page grid and its tools were `repeat(--w, 1fr)`,
  so a tile's rendered width was `box_width ÷ --w` — a tile in a width-1 box and a
  tile in a width-4 box were **different sizes**. Now:
  - Boxes are **content-sized** and pack left→right with `flex-wrap`; a box at width
    N is exactly `N×190 + (N-1)×16 + 32` px wide (byte-identical to the v14 panel).
  - Tool tiles are a **fixed 190px** `auto-fill` track — the same width in every box
    (AC-001-A1) — and **wrap** (never resize) when a box is clamped narrower than its
    natural width (no horizontal page scroll).
  - Tiles use the vertical tile grammar (icon plate over a full-width, 2-line-clamped
    name) at a **fixed 120px height**, so a 1-line and a 2-line name render identical
    height — tiles no longer jump.
- **Box width range widens from 1–6 to 1–8.** A width whose box would be wider than
  your current screen is offered **disabled** ("Wider than this screen") so an admin
  can't set an off-screen box on their own display.
- **Two width-3 boxes sit two-up at ≥1440px**; below that they wrap gracefully.
- **Mobile (≤640px):** each box goes full-width and its tiles cap at 2 columns,
  shrinking below 190px only as needed to avoid any horizontal scroll.

## [12.9.1] — 2026-07-02 — Gate the App Grid width selector to Edit Dashboard mode

### Fixed

- **Box width selector now only appears in Edit Dashboard mode (#240/#241 follow-up).**
  The per-box width control (the `width` label + six 1–6 buttons) rendered for any
  admin at all times, cluttering the normal browsing view. It now shares the same
  gate as box rename/delete — `editing && box.id !== ''` — so it appears only for an
  admin who has turned on **Edit Dashboard** from the header gear, and never on the
  synthetic Uncategorized box. Non-admins still never see it. Width picking and
  persistence inside edit mode are unchanged.

## [12.9.0] — 2026-07-02 — Restore favorites toggle + box rename/delete in the App Grid

### Added

- **Per-tile favorite toggle is back (#240).** The App Grid's tool tiles had
  dropped the favorite control the old Catalog ⋯ menu carried — `setFavorite` and
  the launcher **Favorites** section still existed, but there was no UI to pin or
  unpin. Each tile now shows a ★ toggle (a real `<button>` layered over the tool
  link, corner-anchored above it so a real center click lands on the star, not the
  navigation). Activating it pins/unpins via `POST`/`DELETE /api/favorites/{id}`
  (optimistic, with rollback on failure) and mirrors into the shared services
  context so the ⌘K launcher's Favorites section updates live. Available to every
  logged-in user in the normal view (favoriting is personal, not admin edit).
- **Box (category) rename + delete are back (#241).** `SPEC-app-grid §7` had
  deferred these to the old Catalog CategoryManager, which the App Grid replace
  retired — so admins could create boxes but not rename or delete them. In **Edit
  Dashboard** mode each real category box header now exposes **Rename** (inline
  editor → `PATCH /api/categories/{id}`, optimistic, reconciled to the server's
  canonical name, inline error + rollback on a 409 duplicate) and **Delete**
  (in-place confirm → `DELETE /api/categories/{id}`). Because the FK is
  `ON DELETE SET NULL`, a deleted box's apps fall back to **Uncategorized** — the
  client re-homes them live (clears `categoryId` in the shared services) so they
  don't vanish until reload, and rolls both back if the delete fails. The synthetic
  Uncategorized box and non-admins never get the controls.

### Fixed

- **App Grid drag-reorder browser-gate mock (#239).** The `#35` reorder gate mocked
  `PUT /api/categories/order` as HTTP 200, but the real API returns **204** and the
  client only treats 204 as success — so the keyboard drag-reorder rolled straight
  back under test. The gate mock now returns 204, matching the backend.

### Notes

- Per-tile **status dots (#242)** remain deferred (Caleb's call) — untouched here.
- Edit Dashboard mode + drag-to-rearrange (12.8.0), box width (1–6) + the width
  selector + `grid_width` persistence, the ≤640px 2-column layout, and the a11y
  contract are all unchanged by this restoration.

## [12.8.0] — 2026-07-02 — Restore Edit Dashboard + rearrange categories in the App Grid

### Added

- **Edit Dashboard mode + drag-to-rearrange categories are back.** The App Grid
  that replaced the old Catalog layout had dropped two features Caleb uses daily —
  a **regression**. The admin header gear now carries an **"Edit dashboard"**
  toggle (client-ephemeral, admin-only — a reload returns to view mode). While
  it's on, each real category box shows a drag grip; dragging reorders the boxes
  in the 6-column greedy-pack grid and **persists** the new shared order via
  `PUT /api/categories/order` (optimistic, with rollback if the save fails). The
  grip is a real keyboard-operable button (pointer + touch + keyboard sensors, an
  aria-live reorder announcement), so the a11y path is intact. The synthetic
  Uncategorized box stays pinned last and is not draggable. Box width (1–6), the
  width selector + `grid_width` persistence, and the ≤640px 2-column layout are
  unchanged. `SPEC-app-grid.md §7` updated to move these from "out of v1" to IN
  scope.

## [12.7.2] — 2026-07-01 — App Grid tile name keeps its distinguishing suffix (#195)

### Fixed

- **Sibling tiles with a shared prefix no longer become indistinguishable when a
  tile is narrow.** `ArchiveTeam Warrior1` and `ArchiveTeam Warrior2` previously
  both single-line end-ellipsized to `ArchiveTeam …` (at ≤173px tiles — the 6-col
  layout on a 2560px monitor, see #194), dropping the only identifying token and
  violating design-system principle #4. The `.app-grid-tool-name` rule now wraps
  to a second line (`-webkit-line-clamp: 2`, `overflow-wrap: anywhere`) instead of
  clipping to one, so the distinguishing trailing word stays on screen; names too
  long for two lines still ellipsize the last line, and the full string remains
  reachable via the existing `title` tooltip. CSS-only; CDP-verified at 173/235px.
  (This is the defensive half of #195 — #194 separately raises wide-monitor tiles
  back to ≥200px where names wrap cleanly at the space.)

## [12.7.1] — 2026-07-01 — App Grid fills the wide-monitor canvas (#194)

### Fixed
- The App Grid dashboard now fills the shared **1536px** content width instead
  of stopping short at **1392px** (a leftover from the v14 floating-panel
  layout). On a wide monitor the app tiles used to stay the same size as on a
  1440px screen — "more screen, same content", the tail of the #194 inversion.
  They now grow with the canvas (browser-measured tile width: 216px → 235px at
  2560px), stay ≥200px on desktop, and the grid right-aligns with the header and
  status bar. iPad and phone layouts are unchanged.

## [12.7.0] — 2026-07-01 — v14.1 floating-panel 4-column ceiling

### Changed

- **Category panels now cap at 4 columns on wide monitors, down from 6 (v14.1).**
  Product decision (Caleb + Walt): six columns read sparse on a wide screen, and
  four is the glance sweet spot. The responsive field ladder drops the `≥1300 → 6`
  tier, so it is now **4 / 3 / 2 columns** at `≥1024 / ≥768 / <768`. Panel span is
  still `clamp(appCount, 1, fieldCols)` — now capped at 4 — so a category with
  fewer than 4 apps still hugs its content with no phantom empty columns, and a
  larger category wraps to a second internal row past 4 tiles. Desktop tiles stay
  a fixed **190px** and the v12.6.1 mobile fluid-tile behavior (`minmax(0, 190px)`
  below 768px) is untouched — this only lowers the max column ceiling. Verified in
  a real browser (CDP): no horizontal page overflow at 1536/1440/1300/1024/768/390.
  Design doc `docs/homepad-floating-panel-layout.md` updated (Rev 2026-07-01c).

## [12.6.1] — 2026-07-01 — v14 mobile-overflow hotfix

### Fixed

- **Category panels no longer overflow the viewport on mobile (#212).** On a
  phone (~390px) the v14 floating panels ran past the right edge and the whole
  page scrolled sideways: a 2-column panel of fixed 190px slots was
  `2×190+16+32 = 428px` plus a 48px anchor ≈ 476px, well over the screen. Below
  768px the panel now spans the field and the tiles **shrink below 190px to
  fit** — a deliberate, **mobile-only exception** to the "tiles are fixed 190px
  slots and never stretch" principle (below), taken purely to avoid horizontal
  page overflow. The 48px left anchor also drops to the section's ~16px inset at
  mobile widths. **Desktop (≥1024px) is unchanged** — fixed 190px tiles, 48px
  anchor.

## [12.6.0] — 2026-07-01 — v14 Floating Panel Layout + Usage-Priority Ordering

### Floating glass panels + fixed 190px tiles (A-001…A-006)

The dashboard grid is reborn as a **floating panel field**. Each category — plus
Favorites and Uncategorized — is now its own **glass panel** that hugs its
content: a 3-app category spans three columns, a 5-app category spans five, and
panels **pack left-to-right and wrap** instead of each eating a full row with a
right-side void. Panels use frosted-glass tokens (semi-transparent fill, 10px
blur, 22px radius, layered shadow) in both light and dark mode.

Crucially, tiles are now **fixed 190px slots** and never stretch — fixing the
long-standing defect where a 1440px viewport bloated every tile to ~218px. The
field is responsive (6 / 4 / 3 / 2 columns at ≥1300 / ≥1024 / ≥768 / <768px) with
its left edge anchored at x=48. (**Mobile exception, added in 12.6.1 / #212:**
below 768px the tiles may shrink *below* 190px so a full-width panel fits a phone
without overflowing the page — the "never stretch" rule still holds; only the
"never shrink" side is relaxed, and only on mobile.)

### Usage-priority category ordering

Categories now **auto-sort by how often you open their apps** (rolling 30-day
window), so your most-used category lands top-left. Re-ranking is **stable, not
jittery**: it only happens on dashboard mount, at most once per 24 hours, and a
category only jumps a neighbour when the usage margin is clearly decisive
(hysteresis). A cold-start or cleared-data dashboard falls back to the familiar
admin order. In **Arrange mode** a new **Sort: Auto / Custom** toggle lets you
pin a manual drag order, with a **Reset to auto order** action to hand ordering
back to usage.

### Recently opened chip rail

The "Recently opened" row is restyled to match the panels: compact **name-only
glass chips** (44px tall tap targets, 28×28 icon plate) with the label in
AA-compliant neutral-500. Backed by a new timestamped `homepad.openLog` store
(migrated automatically from the old list) that also feeds the usage ranker.

## [12.5.1] — 2026-06-29

### Six columns at 1440px on large monitors (#201)

The large-monitor grid was rendering only **5 columns at a 1440px-wide viewport**
instead of the spec's **6** (AC-004). The auto-fill column template used a 220px
minimum track width; once the scrollbar (~15px) and the `px-4` page padding (32px)
are subtracted from 1440px, the ~1393px of usable width is **7px short** of fitting
six 16px-gapped 220px columns, so the browser silently dropped to 5.

Trimming the minimum track width to **210px** lets six columns fit (6×210 + 5×16 =
1340 ≤ 1393), giving ~219px tiles at 1440px. Narrower breakpoints are unchanged —
1024px stays 4 columns, 1280px stays 5 — and there is no column **inversion** at
2560px. A new **real-browser regression gate** (`large-monitor-grid.spec.ts`) now
asserts the 6-column count at 1440px so jsdom-green can no longer hide this class
of layout regression.

## [12.5.0] — 2026-06-29

### Gear becomes a unified edit-dashboard menu (v18)

The header **gear** is no longer a single Arrange toggle — it is now a **dropdown
menu** that gathers **every edit-dashboard action** behind one discoverable entry
point. One click on the gear and a user sees, role-appropriately:

- **My Dashboard** (all users): **Arrange tiles** (toggle, checkmark when on) and
  **Add apps** (opens the library).
- **Admin editing** (admins only, amber/shield section): **Edit tiles** (toggle
  for the per-tile icon controls, CategoryManager, and inline add) and **Add
  custom app** — which opens the service form **directly, without first entering
  edit mode**.

The gear icon stays **highlighted** whenever any editing mode is active (Arrange
or Edit tiles), so the "editing is on" signal persists with the menu closed. The
menu closes on outside click, Escape (focus returns to the gear), and after every
action.

The admin **"Edit dashboard"** item has moved **out of the avatar menu** into this
gear menu as **"Edit tiles"**; the avatar menu's "My Dashboard" section is now
symmetric for all roles ("Go to my dashboard"). The standalone "+ Add apps" button
above the grid and the "Done editing" banner exit are unchanged. No API changes.

## [12.4.1] — 2026-06-29

### Design-system alignment — light-mode contrast + 44px touch targets

Kare's v12.4.0 (9aaad1e) alignment review (`design-review-20260629.md`) found the
last-mile light-mode misses left after the #180–#185 a11y push. homepad is the
design system's **reference app**, so it must pass its own bar (AA contrast, ≥44px
targets through the iPad range).

- **#188** — the tile `⋯` menu glyph was `neutral-400` (#a3a3a3) on white = 2.52:1.
  Now `neutral-500` (4.75:1); dark keeps `neutral-400` (~7:1 on near-black).
- **#189** — the quick-launcher placeholder/glyph was #9aa3b8 = 2.53:1 → #6e6e6e
  (~5:1), and the bar grew from 36px to a 44px touch target.
- **#190** — the header settings gear was 36×36 (`h-9 w-9`) → 44×44 (`h-11 w-11`),
  matching the bell and tile `⋯` trigger beside it.
- **#191** — the header "Updated X ago" caption was `neutral-400` = 2.52:1 →
  `neutral-500` in light mode (dark unchanged). The "N not monitored" caption was
  already `neutral-500`.
- **#185** (advisory) — the "+ Add apps" button is now a ≥44px (`min-h-11`) target.

`#182` (account-avatar hit area) was verified already at 44×44 on `main` — the
44px hit box wraps the 34px disc (UserMenu, guarded by `A182`); the review measured
the disc, not the button. `#180/#181/#183` are verified fixed and closed.

## [12.4.0] — 2026-06-28

### App Library search — no-matches hint

Caleb's overnight ask was two App Library improvements: a **search filter** and
an **"Already added" badge**. Both were already shipped in the original
browse/add-from-library modal (`feat A16,A19`): the modal has a "Filter apps…"
input that filters by name, description and category, and an offer with
`added: true` already renders a "✓ Added" affordance instead of a plain "Add"
(it intentionally stays clickable as "Add again" — tested AC-D6 — rather than a
hard-disabled button).

The one genuine gap was in the search: when the filter excluded **every** app
the list rendered blank with no feedback. This release closes that:

- Typing a query that matches nothing now shows **"No apps match …"** (reusing
  the existing `launcher-no-results-title` token) instead of an empty list.
- Pure frontend, no backend change. `src/LibraryBrowse.tsx`.

## [12.3.0] — 2026-06-28

### Arrange mode — settings gear reveals tile reorder grips (#166)

A per-user **settings gear** now sits in the header (left of the alert bell),
shown to every logged-in user. Activating it turns on **Arrange mode**, which
reveals the per-tile **reorder grip** so tiles can be dragged into a new order;
turning it off tucks the grips away again for a clean, decluttered launcher.
Arrange is client-ephemeral — a reload returns to the normal view.

This reconciles the #166 Arrange work with the v12.2.0 (#174) per-tile menu that
shipped to production. Arrange gates **only** the reorder grip. The per-tile
**"⋯"** menu — **Favorite ★** and **Remove from dashboard** — stays present in
both the normal and the Arrange view; favoriting is not behind Arrange.
Favorited tiles still pin to the top Favorites section regardless of mode.

## [12.2.0] — 2026-06-28

### Remove from dashboard + tile descriptions

Two small dashboard improvements.

**Remove from dashboard.** The per-tile **"⋯"** menu previously offered only
*Favorite*. The only way to delete a service was the admin-and-edit-mode
`IconControls` card — so a non-admin user, whose dashboard is entirely their
own (v9), had no way to remove a service they had added. The "⋯" menu now
carries a **"Remove from dashboard"** item that opens a **compact in-menu
confirm** before deleting, available to every user on their own tiles. This
uses the already-owner-scoped `DELETE /api/services/{id}` — no API change.

**Service description on the tile.** The `description` field has always been
stored and returned by the API but was rendered as an empty element when blank.
It now renders as a single line beneath the service name when present, and is
**omitted entirely when empty** (no leftover gap).

Respects `SPEC-settings-admin-vs-user`: removing one's own tile is a personal,
per-user dashboard action — no new route, no global state.

## [12.1.0] — 2026-06-28

### Status Alert History (v17, #165)

Cap5 status-change toasts auto-dismiss in four seconds, so a user who stepped
away had no way to review what changed. v17 adds a **session-persistent,
in-memory alert log**: the v13 poller already diffs service status every ~60s,
so every transition it detects is now also recorded.

- A quiet **bell icon** in the header (right of ⌘K, left of the avatar) with an
  unread badge that appears at ≥1 and caps the display at `99+`.
- Clicking the bell opens the **Alert History panel** (same overlay chrome as
  the ⌘K launcher) listing transitions newest-first — service name, a colored
  from→to status-dot pair, a timestamp, and a "Visit" link that opens the
  service in a new tab. Opening clears the badge; the list survives.
- In-memory only (last 50 events, ring-buffered); resets on reload/logout. No
  backend, no localStorage. The first poll after load records nothing (baseline).
- Escape / ✕ / scrim / a second bell click all close the panel and return focus
  to the bell. One overlay at a time — opening the launcher closes the panel.
- `src/alerts.tsx` (provider + `statusDotClass` helper), `src/AlertHistoryPanel.tsx`,
  bell in `src/AppHeader.tsx`, transition capture in `src/services.tsx`, wiring in
  `src/App.tsx`.

## [12.0.3] — 2026-06-27

### Status-Change Toasts No Longer Replay Stale Alerts (#147)

The status-change toast system left `recentChanges` populated after the
`ToastContainer` consumed it, so any remount of the container would resurrect a
prior poll's status flips as ghost toasts. The container now resets
`recentChanges` to `[]` after consumption, so a remount has nothing stale to
replay.

- `src/Toasts.tsx`: clear `recentChanges` once its toasts have been queued.
- `src/services.tsx`: expose the reset alongside `recentChanges`.

## [12.0.2] — 2026-06-26

### Footer Version Shows the Build SHA, Not "(dev)" (#157)

The prod footer badge read `homepad v12 (dev)` instead of the build's short
commit SHA. The Docker build stage only COPYs the source tree (no `.git`), so
`vite.config.ts`'s `git rev-parse` always threw and `__GIT_SHA__` fell back to
`'dev'`. The image build now threads the commit SHA in as a `GIT_SHA` env var and
Vite reads it first, falling back to git then `'dev'`.

- `Dockerfile`: build stage `ARG GIT_SHA` → `ENV GIT_SHA` before `npm run build`.
- `vite.config.ts`: read `process.env.GIT_SHA` first, then git, then `'dev'`.
- Requires ci-shared to pass `--build-arg GIT_SHA=<short-sha>` on `docker build`.

### Dark-Mode Contrast on the Edit-Dashboard Categories Section (#158)

The admin "Categories" manager (shown in edit mode) carried only light-mode
styling, so its inputs and Add / Save / Delete buttons read washed-out against
the dark panel. Added `dark:` variants — same class of fix as #29.

- `Catalog.tsx`: `dark:` variants on the `CategoryManager` / `CategoryRow`
  inputs and buttons.

## [12.0.1] — 2026-06-26

### Quick-Peek Degraded Dot Fix (#155)

The status quick-peek popover rendered DEGRADED services with an amber dot. They
now render a red dot, matching DOWN — degraded is a problem state and should read
as one.

- `StatusBar.tsx`: DEGRADED maps to the red status dot like DOWN in the popover.

## [12.0.0] — 2026-06-26 — v15 + v16

The v15 and v16 milestones shipped together as 12.0.0.

### Status Bar Quick-Peek (#153) — v16

The status-bar summary chips (UP / DOWN / NOT MONITORED) are now clickable. Each
opens a popover listing the services in that bucket — every row a new-tab link to
the app, with a status dot, alphabetical by name. One popover open at a time;
dismiss on outside click, on Escape (focus returns to the chip), or by re-clicking
the open chip.

- `StatusBar.tsx`: `StatusPeekPopover` (role `dialog`), per-chip trigger buttons,
  outside-click + Escape handlers. The DOWN chip's bucket is DOWN **and** DEGRADED.

### Version Badge Footer + Changelog Overlay (#152) — v15

The footer shows the running app version and short git SHA, injected at build time
via Vite `define` (`__APP_VERSION__` / `__GIT_SHA__`). Clicking the version badge
opens a changelog overlay that browses what shipped in each release, sourced from a
static `src/changelog.json` with a fixed 88px chip gutter (feature / enhancement /
bug-fix / security).

- `ChangelogOverlay.tsx`, `src/changelog.json`, version-footer in `App`.

## [11.0.0] — 2026-06-23 — v14

### Dashboard Status & Recency

- Dashboard status summary bar — at-a-glance up/down/unknown counts across all tiles.
- Recently opened row — a localStorage-backed recency strip of the apps you last launched.
- Uptime sparkline dots gain a hover tooltip with the per-check timestamp and status.
- Ambient status-change toasts — a quiet alert when a service flips up or down.

## [10.0.0] — 2026-06-23 — v13

### Live Status Auto-Refresh

- Live status auto-refresh with a "last updated" indicator — tiles repoll without a
  page reload.

## [9.0.0] — 2026-06-19 — v12

### Settings Boundary Clarity

- The user menu splits into "My Dashboard" (all users) and "Administration"
  (admin only).
- Per-field `[env]` badges mark admin settings sourced from environment configuration.

## [8.0.0] — 2026-06-18 — v11

### Admin/Personal Scope Clarity (#52/#55/#61)

The admin vs. personal settings split was confusing after the v9 per-user model
shipped: "Edit dashboard" and "Admin settings" sat side by side with no scope
signal, the Settings modal was titled "Settings" (reads as personal, behaves as
global), and non-admins had no explanation of where their settings lived.

**Changes:**
- `UserMenu.tsx`: ADMIN section divider (shield icon, amber styling) groups
  admin-only items and separates them from personal actions. "Edit dashboard"
  gets a **personal** scope tag; "Admin settings" gets a **global** scope tag
  (amber). Non-admin users see a "Your tiles… are your personal dashboard" note.
- `SettingsPanel.tsx`: modal retitled **"Admin Panel"** (was "Settings");
  subtitle added: "Changes here are global — they affect all users on this
  homepad." App Library section note updated to say "all users"; System section
  note updated to say "globally to all accounts."
- `Catalog.tsx` (#61): edit-mode banner "Editing your personal dashboard" is
  gated on `adminEdit` (not the general `editMode` flag) so it shows exactly
  when an admin is editing their personal tiles.

All existing `data-testid` values preserved. 327 vitest passing, 0 axe
violations (jest-axe on UserMenu admin role).

### UserMenu Dropdown Z-Index Fix (#57/#58)

The sticky `<header>` at `z-10` established a stacking context; the tile
drag-grips (also `z-10`, later in DOM order) painted over the open UserMenu
dropdown, making menu items unreachable while tiles were present.

**Fix:** `AppHeader.tsx` header lifted from `z-10` → `z-20`. This clears the
grips' `z-10` while remaining below the launcher overlay (`z-60`) and
ServiceForm modal (`z-20` but rendered after the header, so DOM order prevails).

### Real-Browser Regression Gate for Z-Index (#59/#60)

`tests/browser-gate/header-zindex.spec.ts` added: a Playwright spec that opens
the UserMenu dropdown, finds every drag-grip that geometrically overlaps the
dropdown, and asserts `document.elementFromPoint` at each overlap centre returns
a node inside the dropdown, not the grip. This test is invisible to jsdom (no
z-index, no hit-testing) and requires real Chromium — same pattern as the #35
gate. Reverts the header to `z-10` → this spec goes red.

---

## [7.0.0] — 2026-06-13 — v10

Always-on tile drag-and-drop (dnd-kit), per-tile "⋯" overflow menu, real-browser
gate for pointer/touch interactions (#35 fix: menu open on pointerup; dismiss on
pointerdown to guard against synthetic touch tap teardown).

## [6.0.0] — 2026-06-05 — v9

Per-user dashboards: personal tile ordering, favorites, App Library
browse/add (per-user), admin catalog CRUD, admin Settings panel (shared
App Library + read-only system config).

## [5.0.0] — earlier — v8

Command Launcher (⌘K / search overlay, keyboard navigation).

## [4.0.0] — earlier — v7

UX redesign: dark/light theme, redesigned header, UserMenu, v7 design tokens.
