// The ui.shadcn.com rule shared by ds-check.mjs and registry-add.mjs (SPEC-design-system-v2 AC-F06, design-system#11; copied from fleet-feed for SPEC-design-system-v2-migration R1):
// `shadcn add` fetches https://ui.shadcn.com/r/colors/<tailwind.baseColor>.json, and when that host fails it is someone
// else's outage, not drift. Only that failed fetch counts ("Request to https://ui.shadcn.com/r/colors/<x>.json failed,
// reason: …"), and never when the output links shadcn's docs (a broken components.json says "Learn more at
// https://ui.shadcn.com/docs/…": the app's fault). Returns the unreachable url, or undefined.
export function shadcnOutage(out) {
  if (/https:\/\/ui\.shadcn\.com\/docs\b/.test(out)) return undefined;
  return out.match(/Request to (https:\/\/ui\.shadcn\.com\/r\/colors\/[\w-]+\.json) failed, reason:/)?.[1];
}

// The policy both scripts follow, in one place: run once; on an outage retry once; on a second outage warn and pass.
// `run` returns { status, host } (host: the unreachable url when the failure was that outage, else falsy). Returns the
// exit status to use.
export function withOutageRetry(run, label, warning) {
  let r = run();
  if (r.host) {
    console.log(`${label}: shadcn add could not reach ${r.host}; retrying once`);
    r = run();
  }
  if (r.host) {
    console.log(`::warning::${label}: shadcn add could not reach ${r.host} (twice): ${warning}`);
    return 0;
  }
  return r.status;
}
