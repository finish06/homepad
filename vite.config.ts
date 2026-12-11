/// <reference types="vitest/config" />
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { TEST_TIMEOUT_MS } from './src/test/asyncTimeout';

// v15 — version badge. Both values are injected at build time so the footer can
// answer "which build is this?" with no backend call.
//
// #157: the Docker build context has no .git (the build stage only COPYs the
// source tree), so `git rev-parse` always threw and prod footers showed '(dev)'.
// CI knows the commit sha, so the image build threads it in as the GIT_SHA env
// var (Dockerfile ARG/ENV, fed by ci-shared's --build-arg). Read that first;
// fall back to git for a local `vite build`, then to 'dev' so a missing git
// context never fails the build.
const appVersion: string = JSON.parse(readFileSync('./package.json', 'utf8')).version;
let gitSha: string;
const envSha = process.env.GIT_SHA?.trim();
if (envSha && envSha !== 'dev') {
  // ci-shared passes the full 40-char `${{ github.sha }}`; condense it to the
  // 7-char short form (like `git rev-parse --short`) so the footer badge reads
  // cleanly instead of showing a 40-char wall.
  gitSha = envSha.slice(0, 7);
} else {
  try {
    gitSha = execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    gitSha = 'dev';
  }
}

// Same-domain deploy model — the homepad-api is reachable at /api/* in prod
// (Pangolin Ingress path-routes). Vite dev mirrors this by proxying /api/*
// to the local Go backend on :8080.
export default defineConfig({
  plugins: [
    react(),
    // SPEC-design-system-v2-migration R1 — Tailwind 4 through its Vite plugin
    // (no PostCSS config, no tailwind.config); src/index.css is the entry.
    tailwindcss(),
    // SPEC-design-system-v2-migration R2 — preload the Inter Variable face the
    // page sets its text in (latin, upright). The theme's @font-face says
    // `font-display: swap`; without the preload the system font paints first
    // and every line re-flows when Inter lands, which moves the widget row and
    // the grid on load (#773, #843's no-shift rule). Same origin, so the CSP's
    // font-src 'self' covers it; a <link>, not a script, so script-src too.
    {
      name: 'preload-inter',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler(_html, ctx) {
          const font = Object.keys(ctx.bundle ?? {}).find((f) => /\/inter-latin-wght-normal-[\w-]+\.woff2$/.test(f));
          if (!font) return [];
          return [
            {
              tag: 'link',
              attrs: { rel: 'preload', href: `/${font}`, as: 'font', type: 'font/woff2', crossorigin: '' },
              injectTo: 'head',
            },
          ];
        },
      },
    },
    // Release awareness — emit /version.json alongside the bundle. It carries
    // the SAME version/sha pair baked into the JS via `define`, but as a
    // fetchable file nginx serves with no-store, so a long-lived tab can ask
    // "is a newer build deployed than the one I'm running?" (useReleaseCheck).
    {
      name: 'emit-version-json',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify(
            { version: appVersion, sha: gitSha, builtAt: new Date().toISOString() },
            null,
            2,
          ),
        });
      },
    },
  ],
  // `@/` → src/, the alias the registry components import through
  // (components.json aliases).
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __GIT_SHA__: JSON.stringify(gitSha),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: false,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  // Component tests run in jsdom with a mocked API (global fetch / mocked
  // ./api module) — no running backend required. Playwright e2e stays separate
  // under tests/e2e and is excluded here.
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    // #828 — 15s per test, not vitest's 5s default. findBy/waitFor wait up to
    // 3s each on a loaded CI runner (src/test/asyncTimeout.ts), and a test
    // with two or more waits could otherwise be stopped by vitest with a bare
    // "Test timed out" before the query fails with its own message.
    testTimeout: TEST_TIMEOUT_MS,
    // Builds the app once per run for bundle-budget and pwa-icons, so a clean
    // checkout needs no `npm run build` first (SPEC-test-infra-18.3.0).
    globalSetup: './tests/infra/built-dist.global-setup.ts',
    // src/ holds behavior tests colocated with their modules. tests/infra/
    // quarantines the SOURCE-CONTRACT suites — readFileSync greps over the
    // Dockerfile / index.css / configs (P1.4 in the 2026-08-30 review). They
    // are brittle against textual refactors by design, so they live apart:
    // a stylesheet or build-file change knows exactly which suite it must
    // update, and component test runs stay free of infra archaeology.
    include: ['src/**/*.test.{ts,tsx}', 'tests/infra/**/*.test.{ts,tsx}'],
    css: false,
    // ADD adoption (2026-09-15) — the coverage total previously counted root
    // config files, qa-kit/ scripts and the vendored v16 artboard bundles
    // (support.js was 2,097 lines, plus copies of React; both removed in #945), which dragged the
    // reported number to 61.98% while src/ was actually at 94.85%. Scope
    // coverage to shipped source so the threshold measures what we write.
    coverage: {
      provider: 'v8',
      // Print the coverage table even when a test fails. Without it a single
      // red test hid the whole coverage gate (#635).
      reportOnFailure: true,
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/test/**',
        'src/**/*.d.ts',
      ],
      thresholds: {
        statements: 90,
        lines: 90,
        // Raised 85 -> 90 on 2026-10-11, which is what the previous note here
        // asked for. Functions now 91.45% (353/386).
        //
        // The note named two files; only one was still true. App.tsx WAS the hole
        // — 14 of its 28 functions uncovered, all of them the one-line callbacks it
        // hands to its lazy overlays, because nothing in the suite opened an
        // overlay and then closed it. Covered by src/app/App.overlay-wiring.test.tsx
        // (12 cases): App.tsx 50% -> 96%, total 88.08% -> 91.45%.
        //
        // TileDensityToggle.tsx was already at 100% functions when checked — the
        // note had gone stale, presumably covered by its own suite after the note
        // was written. Measured rather than assumed before being acted on.
        functions: 90,
        branches: 88,
      },
    },
  },
});
