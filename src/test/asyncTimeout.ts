// findBy / waitFor wait up to 3s (#828). src/test/setup.ts applies it.
//
// Testing Library gives up after 1s by default. On a loaded CI runner one
// interaction (a click, a state change, a lazy dialog through Suspense) can
// take longer: CI run 8590 timed the same tests about 10x slower than a
// laptop (app-grid-remove-tile: 0.6-2.2s per test, 50-220ms locally), and a
// findBy failed at its 1s limit in a file that already preloaded its lazy
// chunk (#799's fix). Preloading one chunk per file did not remove the cause,
// so the budget is raised once, for every file, and per-call timeouts are
// gone. The preloads stay as well: a cold chunk import is the slowest single
// step, and they keep it out of the first test's budget. The value is about
// 1.5x the slowest whole test in those runs. A wait that passes is no
// slower; only a miss reports later. A query that can't wait (getBy right
// after opening a lazy chunk) is still a bug: use findBy.
export const ASYNC_UTIL_TIMEOUT_MS = 3000;

// A whole test gets 15s (vite.config.ts testTimeout; vitest's default is
// 5s). A test may wait several times (open a dialog, then wait for a save),
// and with 3s per wait two slow waits could pass 5s: vitest would then stop
// the test with a bare "Test timed out" before the query could fail with its
// own message and DOM dump. 15s leaves room for four full waits plus a short
// sleep, so a real miss still reports as the query that missed.
export const TEST_TIMEOUT_MS = 15_000;
