// HOMEPAD_API_UPSTREAM wiring in the web image (SPEC-demo-mode §6.8, AC-024).
// scripts/ci/api-upstream.test.sh runs the entrypoint script itself; this pins
// how the image uses it: nginx.conf picks the snippet up with a wildcard (so a
// missing file is fine and the unset config has no /api), the Dockerfile ships
// the script where the nginx entrypoint runs it, and the build guard runs
// `nginx -t` with and without the snippet.
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const root = process.cwd();
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');
const SCRIPT = 'docker-entrypoint.d/40-homepad-api-upstream.sh';
const INCLUDE = 'include /etc/nginx/snippets/api-proxy*.conf;';

const conf = read('nginx.conf');
const code = conf
  .split('\n')
  .map((l) => l.replace(/#.*/, ''))
  .join('\n');

// Brace depth at the start of each line of the config, comments dropped.
function depthAt(index: number): number {
  let depth = 0;
  for (const ch of code.slice(0, index)) {
    if (ch === '{') depth++;
    if (ch === '}') depth--;
  }
  return depth;
}

describe('nginx.conf and HOMEPAD_API_UPSTREAM', () => {
  it('includes the optional api-proxy snippet once, by wildcard', () => {
    expect(code.split(INCLUDE).length - 1).toBe(1);
  });

  it('includes it at server level, not inside a location', () => {
    const at = code.indexOf(INCLUDE);
    expect(at).toBeGreaterThan(0);
    expect(depthAt(at)).toBe(1);
  });

  it('has no /api location or proxy of its own, so unset serves no /api as before', () => {
    expect(code).not.toMatch(/location[^{]*\/api/);
    expect(code).not.toMatch(/proxy_pass/);
  });

  it('describes the option instead of saying not to proxy /api', () => {
    expect(conf).not.toMatch(/do NOT proxy \/api/i);
    expect(conf).toMatch(/HOMEPAD_API_UPSTREAM/);
  });
});

describe('Dockerfile and HOMEPAD_API_UPSTREAM', () => {
  const dockerfile = read('Dockerfile');
  const lines = dockerfile.split('\n');
  const start = lines.reduce((acc, l, i) => (/^FROM\s+nginx/i.test(l) ? i : acc), -1);
  const runtime = lines.slice(Math.max(start, 0)).join('\n');

  it('copies the script into /docker-entrypoint.d/ in the runtime stage', () => {
    expect(runtime).toMatch(
      new RegExp(`^COPY\\s+${SCRIPT.replace(/\./g, '\\.')}\\s+/docker-entrypoint\\.d/`, 'm'),
    );
  });

  it('makes it executable (the entrypoint skips a .sh without the exec bit)', () => {
    expect(runtime).toMatch(/chmod\s+(755|\+x|0755)\s+\/docker-entrypoint\.d\/40-homepad-api-upstream\.sh/);
  });

  it('runs nginx -t with the snippet written, then without it', () => {
    const guard = runtime.slice(runtime.indexOf('RUN grep'));
    const withIt = guard.indexOf('HOMEPAD_API_UPSTREAM=http://127.0.0.1:8080 /docker-entrypoint.d/40-homepad-api-upstream.sh');
    const firstTest = guard.indexOf('nginx -t', withIt);
    const removed = guard.indexOf('rm /etc/nginx/snippets/api-proxy.conf', firstTest);
    const secondTest = guard.indexOf('nginx -t', removed);
    expect(withIt).toBeGreaterThan(0);
    expect(firstTest).toBeGreaterThan(withIt);
    expect(removed).toBeGreaterThan(firstTest);
    expect(secondTest).toBeGreaterThan(removed);
  });

  it('runs nginx -t only those two times (the unset config is the last one tested)', () => {
    const guard = runtime.slice(runtime.indexOf('RUN grep'));
    expect(guard.match(/&& nginx -t\b/g)).toHaveLength(2);
  });

  it('keeps the image on port 80 (Cloud Run uses container_port = 80)', () => {
    expect(runtime).toMatch(/^EXPOSE 80$/m);
    expect(conf).toMatch(/^\s*listen 80;/m);
  });

  it('keeps the script executable in the source tree', () => {
    // A file mode check, not `git ls-files`, so it also works with no .git.
    expect(statSync(resolve(root, SCRIPT)).mode & 0o111).toBe(0o111);
  });
});

describe('README and HOMEPAD_API_UPSTREAM', () => {
  it('documents the option', () => {
    expect(read('README.md')).toMatch(/HOMEPAD_API_UPSTREAM/);
  });
});
