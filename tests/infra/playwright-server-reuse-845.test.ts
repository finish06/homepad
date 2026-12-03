import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// #845 — both Playwright configs used to set reuseExistingServer to !CI. On a
// laptop, a preview server another worktree (or agent) left on the port was
// then used silently, so the run tested that build, not this one. Reuse is
// now opt-in with PW_REUSE_SERVER (1, true or yes); otherwise a busy port fails
// loudly.

// The gate config probes for a CDP sidecar when it loads; deciding "off" up
// front skips the probe (tests/browser-gate/sidecar.ts).
async function load() {
  vi.resetModules();
  vi.stubEnv('HOMEPAD_GATE_CDP', 'off');
  vi.stubEnv('CI', '');
  const e2e = (await import('../../playwright.config')).default;
  const gate = (await import('../../playwright.gate.config')).default;
  const servers = [e2e.webServer, gate.webServer].flatMap((s) => (Array.isArray(s) ? s : s ? [s] : []));
  return servers.map((s) => s.reuseExistingServer);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Playwright reuses a running server only on request (#845)', () => {
  it('starts its own servers by default, without CI set', async () => {
    vi.stubEnv('PW_REUSE_SERVER', '');
    expect(await load()).toEqual([false, false, false]);
  });

  it.each(['1', 'true', 'TRUE', 'yes', ' Yes '])('reuses them with PW_REUSE_SERVER=%j', async (value) => {
    vi.stubEnv('PW_REUSE_SERVER', value);
    expect(await load()).toEqual([true, true, true]);
  });

  it.each(['0', 'false', 'no', 'off', 'maybe'])('does not reuse with PW_REUSE_SERVER=%j', async (value) => {
    vi.stubEnv('PW_REUSE_SERVER', value);
    expect(await load()).toEqual([false, false, false]);
  });
});

// If two runs start at once, both see the port free and both start a server.
// Without --strictPort the second vite preview moves to the next free port,
// and its Playwright run then tests the first run's server. With it, Vite
// exits and the run fails.
describe('the preview servers never move to another port (#845)', () => {
  it.each(['preview', 'preview:e2e'])('npm run %s passes --strictPort', (name) => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));
    expect(pkg.scripts[name]).toMatch(/^vite preview --port \d+ --strictPort$/);
  });
});
