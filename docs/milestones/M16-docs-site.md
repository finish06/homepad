# Milestone: M16 — Docs site

**Target Maturity:** GA (maintain)
**Status:** COMPLETE
**Horizon:** DONE
**Started:** 2026-12-11
**Completed:** 2026-12-11 (docs live at gethomepad.dev/docs; first sync on v18.18.1)
**Created:** 2026-12-11, on Caleb's call ("Create new milestone to deliver docs site. Get that done."), after a look at DashLit, whose docs site is a large part of its pitch.

## Goal

Give Homepad a real user documentation site at `gethomepad.dev/docs`: how to install, set up and run it, kept in step with each release by a deterministic job, not by hand.

## Success Criteria

- [x] A docs site at `gethomepad.dev/docs`, built with VitePress inside the marketing site (`Code/getHomepad`), with local search and light and dark themes. No new domain, DNS or hosting
- [x] Pages: getting started, install with Docker Compose, configuration, first run, apps and layout, accounts and roles, kid accounts, single sign-on, status and monitoring, widgets, backup and import, upgrading, reverse proxy, troubleshooting, API reference, changelog
- [x] Every fact on the site is checked against the code; no internal hostnames, IPs or personal details
- [x] The landing page links to the docs; the homepad README links to the docs
- [x] A deterministic job (no LLM, no hand step) syncs the release-tracking pages from homepad at each release tag: the version, the changelog, the API reference and the configuration page. It polls for a new tag on a schedule, is idempotent on the same tag, and deploys only if the build and tests pass
- [x] homepad has a `docs/configuration.md` that a Go test keeps matching the environment variables the API reads, the way `docs_reference_test.go` keeps the API reference matching the routes
- [x] The site is live on gethomepad.dev and a sync has run end to end on a real release tag

## Appetite

Medium. One cycle: the site and its pages, then the sync job and the configuration test.

## Features

| Feature | From | Position | Status | Cycle |
|---------|------|----------|--------|-------|
| Docs site at gethomepad.dev/docs (spec in `Code/getHomepad` `specs/`) | Caleb, 2026-12-11 | DONE | getHomepad #62 (0.14.0), live 2026-12-11 | 1 |
| Per-release docs sync job | Caleb, 2026-12-11 ("a deterministic job to update this page when each release") | DONE | getHomepad #62 (`docs-sync.yml`). First run on v18.18.1 committed `3052ab2` and deployed; a rerun on the same tag made no commit | 1 |
| `docs/configuration.md` plus its drift test | Needed by the sync job | DONE | #946, released in 18.18.1 (#950) | 1 |

## Dependencies

- #945 (merged 2026-12-11): `docs/api-reference.md`, `docs/architecture-diagrams.md` and the route drift test that the sync relies on.
- #947: follow-ups from #945's review (Handler column check, email and hostname cleanup).

## Risks

- **Drift between the guide pages and the app.** Only the release-tracking pages are generated. Hand-written guides can still go stale; the sync covers the parts that change most.
- **Tag events don't always fire here.** The sync polls for the latest tag on a schedule instead of depending on the tag event alone.
- **The job deploys the marketing site without review.** That is accepted because it only changes generated pages, and the build and tests gate it.

## Follow-ups

- The marketing site's old `/settings/` page overlaps `/docs/configuration/` and isn't synced. Redirect it.
- The single sign-on button reads "Log in with PocketID" for every provider. The docs say so.
- #947: follow-ups from #945's review.
