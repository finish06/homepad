#!/usr/bin/env node
// homepad's CI drift check (SPEC-design-system-v2-migration AC-R1-5; copied from fleet-feed, AC-F06): node scripts/ds-lock.mjs --check, plus
// the ui.shadcn.com rule. ds-lock hashes what a real `npx shadcn@4 add` installs, and that add fetches
// https://ui.shadcn.com/r/colors/<tailwind.baseColor>.json (design-system#11). When that host fails the add fails and
// ds-lock exits 2. That's someone else's outage, not drift: AC-F06 retries it once, then reports it as a warning and
// exits 0. Only that failed fetch is waived (shadcn-outage.mjs). Every other result passes through: 0 ok, 1 drift,
// 2 can't run.
import { spawnSync } from "node:child_process";
import { shadcnOutage, withOutageRetry } from "./shadcn-outage.mjs";

function check() {
  // ds-lock (a locked registry file) runs `npx --yes shadcn@4 add` with this environment, registry token included:
  // install scripts off for anything npx fetches or installs (#867 review).
  const r = spawnSync(process.execPath, ["scripts/ds-lock.mjs", "--check"], {
    encoding: "utf8",
    env: { ...process.env, npm_config_ignore_scripts: "true" },
  });
  if (r.error) {
    // Couldn't start ds-lock at all (EAGAIN, ENOMEM): "can't run", never "drift".
    console.error(`ds-check: could not run ds-lock: ${r.error.message}`);
    process.exit(2);
  }
  process.stdout.write(r.stdout ?? "");
  process.stderr.write(r.stderr ?? "");
  const out = `${r.stdout}${r.stderr}`;
  const host = r.status === 2 && /ds-lock: npx shadcn@4 add .* failed/.test(out) && shadcnOutage(out);
  return { status: r.status ?? 2, host };
}

process.exit(withOutageRetry(check, "ds-check", "drift NOT checked (an outage, not drift)"));
