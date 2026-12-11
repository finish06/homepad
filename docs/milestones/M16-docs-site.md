# Milestone: M16 — Docs site

**Target Maturity:** GA (maintain)
**Status:** IN_PROGRESS
**Horizon:** NOW
**Started:** 2026-12-11
**Created:** 2026-12-11, on Caleb's call ("Create new milestone to deliver docs site. Get that done."), after a look at DashLit, whose docs site is a large part of its pitch.

## Goal

Give Homepad a real user documentation site at `gethomepad.dev/docs`: how to install, set up and run it, kept in step with each release by a deterministic job, not by hand.

## Success Criteria

- [ ] A docs site at `gethomepad.dev/docs`, built with VitePress inside the marketing site (`Code/getHomepad`), with local search and light and dark themes. No new domain, DNS or hosting
- [ ] Pages: getting started, install with Docker Compose, configuration, first run, apps and layout, accounts and roles, kid accounts, single sign-on, status and monitoring, widgets, backup and import, upgrading, reverse proxy, troubleshooting, API reference, changelog
- [ ] Every fact on the site is checked against the code; no internal hostnames, IPs or personal details
- [ ] The landing page links to the docs; the homepad README links to the docs
- [ ] A deterministic job (no LLM, no hand step) syncs the release-tracking pages from homepad at each release tag: the version, the changelog, the API reference and the configuration page. It polls for a new tag on a schedule, is idempotent on the same tag, and deploys only if the build and tests pass
- [ ] homepad has a `docs/configuration.md` that a Go test keeps matching the environment variables the API reads, the way `docs_reference_test.go` keeps the API reference matching the routes
- [ ] The site is live on gethomepad.dev and a sync has run end to end on a real release tag

## Appetite

Medium. One cycle: the site and its pages, then the sync job and the configuration test.

## Features

| Feature | From | Position | Status | Cycle |
|---------|------|----------|--------|-------|
| Docs site at gethomepad.dev/docs (spec in `Code/getHomepad` `specs/`) | Caleb, 2026-12-11 | IN_PROGRESS | Building | 1 |
| Per-release docs sync job | Caleb, 2026-12-11 ("a deterministic job to update this page when each release") | IN_PROGRESS | Building | 1 |
| `docs/configuration.md` plus its drift test | Needed by the sync job | IN_PROGRESS | Building | 1 |

## Dependencies

- #945 (merged 2026-12-11): `docs/api-reference.md`, `docs/architecture-diagrams.md` and the route drift test that the sync relies on.
- #947: follow-ups from #945's review (Handler column check, email and hostname cleanup).

## Risks

- **Drift between the guide pages and the app.** Only the release-tracking pages are generated. Hand-written guides can still go stale; the sync covers the parts that change most.
- **Tag events don't always fire here.** The sync polls for the latest tag on a schedule instead of depending on the tag event alone.
- **The job deploys the marketing site without review.** That is accepted because it only changes generated pages, and the build and tests gate it.
