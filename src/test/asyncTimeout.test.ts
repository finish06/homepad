import { describe, expect, it } from 'vitest';
import { getConfig } from '@testing-library/react';
import { ASYNC_UTIL_TIMEOUT_MS, TEST_TIMEOUT_MS } from './asyncTimeout';

// #828 — findBy and waitFor get 3s, set once in the test setup, and a whole
// test gets room for several of those waits (vite.config.ts testTimeout).
describe('async query and test timeouts (#828)', () => {
  it('findBy and waitFor wait ASYNC_UTIL_TIMEOUT_MS, set for every file by the setup', () => {
    expect(ASYNC_UTIL_TIMEOUT_MS).toBe(3000);
    expect(getConfig().asyncUtilTimeout).toBe(ASYNC_UTIL_TIMEOUT_MS);
  });

  it('a test may run several full waits before vitest stops it', () => {
    expect(TEST_TIMEOUT_MS).toBe(15_000);
    expect(TEST_TIMEOUT_MS).toBeGreaterThanOrEqual(4 * ASYNC_UTIL_TIMEOUT_MS);
  });

  it('vitest runs with that test timeout', () => {
    // The worker's resolved config: the value vite.config.ts set.
    const worker = (globalThis as { __vitest_worker__?: { config?: { testTimeout?: number } } }).__vitest_worker__;
    expect(worker?.config?.testTimeout).toBe(TEST_TIMEOUT_MS);
  });
});
