// #977 round 4 (review 2751) — useServicesRetry's re-entrancy guard: two
// presses before React re-renders send ONE reload, even against a reload
// that does not coalesce by itself (a test double of the provider).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useServicesRetry } from './ServicesLoadError';
import { useServicesContext } from '../services';

vi.mock('../services', () => ({ useServicesContext: vi.fn() }));
afterEach(() => vi.clearAllMocks());

describe('#977 r4-3 — a double Retry sends one reload', () => {
  it('two retry() calls in the same tick call reload once', async () => {
    let release: (v: boolean) => void = () => {};
    const reload = vi.fn(() => new Promise<boolean>((r) => (release = r)));
    vi.mocked(useServicesContext).mockReturnValue({ items: null, status: 'error', reload } as unknown as ReturnType<
      typeof useServicesContext
    >);
    const { result } = renderHook(() => useServicesRetry());
    let both: Promise<unknown> = Promise.resolve();
    act(() => {
      const { retry } = result.current; // the same render's closure, twice
      both = Promise.all([retry(), retry()]);
    });
    expect(reload).toHaveBeenCalledTimes(1);
    await act(async () => {
      release(false);
      await both;
    });
    // Free again once it settled.
    act(() => {
      void result.current.retry();
    });
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
