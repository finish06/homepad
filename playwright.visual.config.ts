import { defineConfig, devices } from '@playwright/test';

// SPEC-design-system-v2-migration AC-G3 — the before / after capture
// (tests/visual/capture.spec.ts) against the BUILT app served by vite preview,
// with the API mocked. Its own port, so it can run next to the gate (4173),
// e2e (4174) and the CSP server (4175).
const PORT = Number(process.env.VISUAL_PORT ?? 4186);

export default defineConfig({
  testDir: './tests/visual',
  timeout: 60_000,
  reporter: 'line',
  workers: 4,
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}`, timezoneId: 'UTC', locale: 'en-US' },
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
