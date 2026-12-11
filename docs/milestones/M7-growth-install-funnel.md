# Milestone: M7 — Growth: an install a stranger finishes, then a launch

**Target Maturity:** GA (maintain)
**Status:** PAUSED (moved to Later 2026-12-07, Caleb)
**Horizon:** LATER
**Started:** 2026-10-13
**Target:** 2026-11-12 (30 days) — **missed**; Caleb accepted this on 2026-11-07 and the work continues as organic growth
**Owner:** Caleb (goal); homepad-21 runs it autonomously (Caleb, 2026-10-13: "free to run here, keep me updated, never share confidential info")

## Goal

**Triple gethomepad.dev traffic in 30 days** (Umami), and get more people starring and pulling Homepad on GitHub.

From this baseline there is little to lose, and every visitor we win is lost at the install step. So: **fix the funnel first** (week 1), **then launch** (week 2+). Caleb publishes the launch posts himself; I draft them.

## Baseline (2026-10-13)

| Metric | Value | Source |
|---|---|---|
| gethomepad.dev visitors / 30d (09-13 → 10-13) | **32** (prior 30d: 20); pageviews 42; bounce 91%; avg visit 14s | Umami, Joe's pull (getHomepad #26) |
| gethomepad.dev engaged sessions / 30d | `scroll-depth` 41 · `github-click` 21 · `demo-click` 4 | Umami events |
| Bot share (estimate) | ~42% of city-resolved visitors are in cloud-DC cities, so the human baseline is ~15–20 / 30d | Joe, #26 §6 |
| Referrers (90d) | github.com 6, google 3, bing 2; ~93% direct/none; **no UTM ever** | Umami |
| Zero-visitor days | 18 of the last 31 | Umami |
| GitHub stars / forks | 0 / 0 | api.github.com |
| GitHub unique visitors / 14d | 9 (27 views); referrers: Google 1, chatgpt.com 1 | repo traffic API |
| GitHub clones / 14d | 488 by 166 unique cloners: mostly automation (Actions checkouts, mirrors), not people | repo traffic API |
| GHCR total downloads | homepad 1 · homepad-api 1 (both images went public or first released 2026-10-13) | package pages |

**Target (2026-11-12):** ≥ 96 visitors / 30d on Umami's counter (3 × 32). Because ~40% of today's counter is bots, the goal is also tracked on a bot-resistant proxy: **`scroll-depth` sessions ≥ 3× 41** and **`install-copy` + `demo-click`**. The launch posts carry `utm_*` tags (launch kit), so the weekly pull can attribute each channel.

## Funnel defects found (2026-10-13)

1. **No one-command install.**
   - `compose.yaml` builds **both** images from source: `build:` from this repo and from a git URL of homepad-api.
   - There is no public API image at all.
   - The `api` service `depends_on: gatus`.
   - Competitors (Homepage, Homarr, Dashy, Heimdall) install with one `docker run`.
2. **The web image can't be used on its own.** Its nginx config has no `/api/` proxy; that only works through the separately mounted `deploy/compose/nginx.conf`.
3. **The README is written for developers.**
   - It has a k3s namespace diagram, spec AC references, a stale `v15.6.0` badge, and no screenshot or quickstart near the top.
   - The repo root carries internal files: STATUS*.md, retros/, qa-artifacts/, design-review-*.md. Fixed 2026-12-10 in #945: moved to `docs/archive/` or deleted.
4. **The GitHub repos had no topics and no homepage.** Fixed 2026-10-13.
5. **The pitch differs everywhere.** The site, the GitHub description and the README describe three different products.

## Success Criteria

- [ ] Umami: 30-day visitors at ≥ 3× the baseline by 2026-11-12, measured by Joe's pull — **missed** (45 of 96 on 11-09, 46 on 11-16; accepted 11-07). Still the goal, with no date
- [x] A stranger installs with **one command** and sees a working dashboard. Verified on a clean Docker host, with a log (16.7.4, 2026-10-13: healthy in 16s, arm64)
- [x] Public, version-tagged images for **both** web and API on GHCR (`:16.7.x`, `:latest`), amd64 and arm64
- [x] The README leads with a screenshot, the one-command install and the comparison
- [x] The site's install steps match the README; CTAs are tracked as Umami events; SEO basics are in place (getHomepad 0.4.0)
- [~] A launch kit drafted for Caleb (r/selfhosted, r/homelab, selfh.st, Show HN, AlternativeTo); posting dates and results logged here
- [ ] GitHub stars and GHCR pulls tracked weekly in this file — stars are in the weekly table; GHCR pulls are not yet
- [ ] The launch posts go out (Caleb posts them; drafts are ready)

## Features

| Feature | Repo | Position | Notes |
|---|---|---|---|
| Public API image on GHCR (+ semver tags on both) | homepad-api, homepad | DONE | Copy homepad's `ghcr-release.yml`; add `v*` tag handling |
| Quickstart compose (published images, Gatus optional) | homepad | DONE | nginx config inlined via compose `configs:`, so the published image is enough and prod's ConfigMap is untouched |
| README rewrite | homepad, homepad-api | DONE (homepad) | Move developer content to `docs/development.md` |
| Site funnel + SEO | getHomepad | DONE | 0.4.0 live |
| Launch kit | — | DOWNHILL | Drafts for Caleb; posting is his |
| Competitive features (import from Homepage config, Docker discovery) | homepad, homepad-api | IDEA | Only after the launch shows what people ask for; each needs a spec |

## Risks

| Risk | Mitigation |
|---|---|
| Launch traffic hits a broken install | Funnel first; a clean-host install test before any post |
| Leaking internal details on public surfaces | Public text never carries the prod URL, cluster names, internal hostnames or IPs; reviewed before each publish |
| Changing what prod runs | Prod uses the homelab ConfigMap and the internal registry; nothing in this milestone changes those |
| Growth depends on channels only Caleb can post to | Drafts ready early; the timing is Caleb's |

## Cycles

| Cycle | Features Advanced | Status | Outcome |
|---|---|---|---|
| cycle-3 | API image, quickstart compose, README, site, launch kit | COMPLETE (2026-11-22) | `.add/cycles/cycle-3.md` — funnel done; launch posts wait on Caleb |

## Progress log

| Date | Event |
|---|---|
| 2026-11-22 | Roadmap refresh: target marked missed, milestone kept in Now for organic growth and the launch. 17.0.0, 17.1.0 and 18.0.0 shipped in the meantime (M8); the README and site show 18.0.0 (homepad #616, getHomepad #41) |
| 2026-10-13 | Goal set. GitHub metadata fixed on both repos: homepage gethomepad.dev, a user-facing description, 12 topics |
| 2026-10-13 | 16.7.3 and 16.7.4 released (public multi-arch images, one-file install, user README, public App Library seed). Site 0.4.0 live. GitHub Releases created. Demo live status redesigned to option A (homelab snapshot), waiting on Joe/Gus. Launch kit drafted. Baseline hint from Joe: the demo had zero visitors on 18 of the last 31 days |

## Weekly tracking

Automated by Joe's `homelab/umami-weekly` (kube1 cron, read-only, every Monday; extended past 2026-11-12 with no end date), posting to getHomepad #26. The 30-day numbers move during the day, so each row's Source names the weekly pull it came from, with its time in UTC (#540).

| Date | Visitors / 30d | vs target 96 | scroll-depth / 30d | demo-click | github-click | DC-city share | GitHub stars | Notes | Source |
|---|---|---|---|---|---|---|---|---|---|
| 2026-10-13 | 34 | 35% | 45 | 5 | 22 | 42% | 0 | Pre-launch. List PRs opened: awesome-startpage #61, awesome-pwa #549 | getHomepad #26 weekly pull, 2026-10-13 21:06Z |
| 2026-10-19 | 31 | 32% | 53 | 6 | 13 | 16% | 0 | Pre-launch. IGNORE_IP set 10-15, so the owner's visits no longer count (38 → 31). Demo shows live status from 10-17 (homepad-api #76). Site 0.4.1 has images recaptured from the live demo (getHomepad #29). awesome-startpage #61 merged; awesome-pwa #549 still open. First referral with a UTM: `chatgpt.com` (1). | getHomepad #26 weekly pull, 2026-10-19 12:17Z |
| 2026-10-26 | 38 | 40% | 76 | 9 | 15 | 14% | 0 | Still pre-launch; organic growth only (+7 in a week). GitHub 14d views fell to 16 / 11 unique. Kid accounts spec, UX and plan approved and merged (#541), targeting 17.0.0. awesome-pwa #549 still open. r/selfhosted launch post pending Caleb (suggested Wed 10-28). | getHomepad #26 weekly pull, 2026-10-26 12:17Z |
| 2026-11-02 | 40 | 42% | 92 | 11 | 11 | 19% | 1 | Still pre-launch. 17.0.0 with kid accounts shipped 10-31, on the demo too. The site has a kid accounts section (site 0.5.1); `kids-click` fired 2 times in 30d. First GitHub star. GitHub 14d views 30 / 19 unique, clones 87. Launch posts still waiting on Caleb. | getHomepad #26 weekly pull, 2026-11-02 13:17Z |
| 2026-11-09 | 45 | 47% | 103 | 13 | 10 | 13% | 1 | Organic only; the 3x target was accepted as missed on 11-07. awesome-homelab #15 merged 11-08; awesome-dashboard #56 and awesome-pwa #549 still open. The README and site lead with the new positioning (site hero live 11-07). 17.1.0 (household accounts, backup and import, status widgets) waits on the staging CI fix #560. GitHub 14d views 43 / 28 unique, clones 175 / 74 unique. Prior 30d: 33 visitors. Launch posts still waiting on Caleb. | getHomepad #26 weekly pull, 2026-11-09 13:17Z |
| 2026-11-16 | 46 | 48% | 104 | 12 | 5 | 12% | 1 | Organic only. 30d visitors 45 → 46 in a week; prior 30d: 31. Bounce 24%. Top referrers (90d): github.com 10, search engines 15. awesome-dashboard #56 and awesome-pwa #549 still open. 17.1.0 still waits on the staging CI fix #560. GitHub 14d views 41 / 26 unique, clones 222 / 91 unique. Launch posts still waiting on Caleb. | getHomepad #26 weekly pull, 2026-11-16 13:17Z |
| 2026-11-23 | 54 | 56% | 111 | 14 | 5 | 16% | 1 | Organic only. 30d visitors 46 → 54 in a week, the biggest weekly gain so far; prior 30d: 35. Bounce 32%. Zero-visitor days down from 8 to 5. Top referrers (90d): github.com 11, google.com 8. `kids-click` 3 and `household-click` 1 in 30d. 18.0.0 (11-22) and 18.0.1 (11-23) shipped. awesome-dashboard #56 now has a merge conflict; awesome-pwa #549 still open, no maintainer comments on either. GitHub 14d views 45 / 26 unique, clones 404 / 155 unique. Launch posts still waiting on Caleb. | getHomepad #26 weekly pull, 2026-11-23 13:17Z |
