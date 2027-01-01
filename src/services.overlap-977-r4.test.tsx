// #977 round 4 (review 2751) — the provider owns reload coalescing (one
// baseline out at a time, one more after it when the catalog changed while it
// was out) and an add's effect survives any baseline sent before the add.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ServicesProvider, useServicesContext, type StatusChange } from './services';
import { refreshStatus, servicesWithStatus, type Service } from './api';
import { useServicesRetry } from './app/ServicesLoadError';

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return { ...actual, servicesWithStatus: vi.fn(), refreshStatus: vi.fn() };
});
const mockedList = vi.mocked(servicesWithStatus);
const mockedRefresh = vi.mocked(refreshStatus);

type Answer = { status: number; services: Service[] };
// Every GET /api/services waits here until the test answers it.
let pending: Array<(a: Answer) => void>;

function svc(id: string, status: Service['status']): Service {
  return {
    id,
    slug: id,
    name: `App ${id}`,
    description: '',
    url: `https://${id}.test`,
    icon: '',
    status,
    favorite: false,
    iconLight: false,
    iconDark: false,
  };
}
const ok = (services: Service[]): Answer => ({ status: 200, services });
const fail: Answer = { status: 500, services: [] };

const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider>{children}</ServicesProvider>;

// Every non-empty batch of toastable flips the provider published.
let toasts: StatusChange[][];

function useProbe() {
  const ctx = useServicesContext()!;
  if (ctx.recentChanges.length && toasts[toasts.length - 1] !== ctx.recentChanges) toasts.push(ctx.recentChanges);
  return ctx;
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function answer(i: number, a: Answer) {
  await act(async () => {
    pending[i](a);
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function poll() {
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 0));
  });
}

const ids = (list: Service[] | null | undefined) => (list ?? []).map((s) => `${s.id}:${s.status}`);

async function mountWith(first: Service[]) {
  const hook = renderHook(() => useProbe(), { wrapper });
  await flush();
  expect(pending).toHaveLength(1);
  await answer(0, ok(first));
  expect(ids(hook.result.current.items)).toEqual(ids(first));
  return hook;
}

beforeEach(() => {
  pending = [];
  toasts = [];
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  mockedList.mockImplementation(() => new Promise<Answer>((resolve) => pending.push(resolve)));
});
afterEach(() => vi.clearAllMocks());


const NEW = svc('n', 'UNKNOWN');

describe('#977 r4-1 — the provider coalesces baseline reloads and keeps adds', () => {
  it('(b) an add while a baseline reload is out: the reload\'s older snapshot lands, the app stays', async () => {
    const { result } = await mountWith([svc('a', 'UP')]);
    act(() => {
      void result.current.reload!({ changed: true }); // e.g. after an import
    });
    await flush();
    expect(pending).toHaveLength(2);
    act(() => result.current.addItem!(NEW));
    expect(ids(result.current.items)).toEqual(['a:UP', 'n:UNKNOWN']);
    await answer(1, ok([svc('a', 'UP'), svc('c', 'UP')])); // sent before the add
    expect(ids(result.current.items)).toEqual(['a:UP', 'c:UP', 'n:UNKNOWN']);
    expect(toasts).toEqual([]);
  });

  it('a reload while a baseline is out joins it: no second GET, the same result', async () => {
    const { result } = await mountWith([svc('a', 'UP')]);
    let r1: unknown;
    let r2: unknown;
    act(() => {
      void result.current.reload!().then((r) => (r1 = r));
      void result.current.reload!().then((r) => (r2 = r));
    });
    await flush();
    expect(pending).toHaveLength(2);
    await answer(1, ok([svc('a', 'DOWN')]));
    expect(r1).toBe(true);
    expect(r2).toBe(true);
    await flush();
    expect(pending).toHaveLength(2);
  });

  it('a reload after a change while a baseline is out: once more after it lands, and its list wins', async () => {
    const { result } = await mountWith([svc('a', 'UP')]);
    let first: unknown;
    let second: unknown;
    act(() => {
      void result.current.reload!().then((r) => (first = r));
    });
    await flush();
    act(() => {
      void result.current.reload!({ changed: true }).then((r) => (second = r)); // an import applied meanwhile
      void result.current.reload!({ changed: true }); // and another caller: still ONE more
    });
    await flush();
    expect(pending).toHaveLength(2);
    await answer(1, ok([svc('a', 'UP'), svc('b', 'UP')]));
    expect(pending).toHaveLength(3);
    expect(first).toBeUndefined();
    await answer(2, ok([svc('c', 'UP')]));
    expect(ids(result.current.items)).toEqual(['c:UP']);
    expect(first).toBe(true);
    expect(second).toBe(true);
    await flush();
    expect(pending).toHaveLength(3);
  });
});

describe('#977 r4-4 — a Retry after the session ended reports the session end, not a load failure', () => {
  function mountAuthed() {
    const onUnauthorized = vi.fn();
    const authWrapper = ({ children }: { children: ReactNode }) => (
      <ServicesProvider onUnauthorized={onUnauthorized}>{children}</ServicesProvider>
    );
    const hook = renderHook(() => ({ ctx: useProbe(), retry: useServicesRetry() }), { wrapper: authWrapper });
    return { ...hook, onUnauthorized };
  }

  it('the Retry\'s own GET answers 401: the sign-in path is told, nothing is announced', async () => {
    const { result, onUnauthorized } = mountAuthed();
    await flush();
    await answer(0, fail);
    let retried: Promise<void> = Promise.resolve();
    act(() => {
      retried = result.current.retry.retry();
    });
    await flush();
    await answer(1, { status: 401, services: [] });
    await act(async () => {
      await retried;
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(result.current.retry.said).toBe('');
  });

  it('polling already stopped by a 401: a Retry tells the sign-in path again and announces nothing', async () => {
    const { result, onUnauthorized } = mountAuthed();
    await flush();
    await answer(0, fail);
    await poll();
    await answer(1, { status: 401, services: [] });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.ctx.reload!();
    });
    expect(outcome).toBe('unauthorized');
    await act(async () => {
      await result.current.retry.retry();
    });
    expect(pending).toHaveLength(2); // no GET: the session is over
    expect(onUnauthorized).toHaveBeenCalledTimes(3);
    expect(result.current.retry.said).toBe('');
  });
});

describe('#977 r4-5 — an effect re-run (pollMs change) rebuilds the deferred poll chain', () => {
  it('a refresh after the re-run reports the reload it waited for, not the cancelled run\'s false', async () => {
    let pollMs = 60_000;
    const pollWrapper = ({ children }: { children: ReactNode }) => (
      <ServicesProvider pollMs={pollMs}>{children}</ServicesProvider>
    );
    const { result, rerender } = renderHook(() => useProbe(), { wrapper: pollWrapper });
    await flush();
    await answer(0, ok([svc('a', 'UP')]));
    act(() => {
      void result.current.reload!(); // a baseline out (run A)
    });
    await flush();
    expect(pending).toHaveLength(2);
    await poll(); // deferred behind it: the chain is built from run A's load
    pollMs = 30_000;
    rerender(); // the effect re-runs (run B): its own initial load
    await flush();
    expect(pending).toHaveLength(3);
    mockedRefresh.mockResolvedValue({ ok: true, status: 200, asOf: '2027-01-01T11:00:00Z' });
    let outcome = '';
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = result.current.refresh().then((o) => (outcome = o));
    });
    await flush();
    await answer(1, ok([svc('a', 'UP')])); // run A's reload: cancelled
    await answer(2, ok([svc('a', 'DOWN')])); // run B's baseline
    // The refresh's own GET, whenever it goes out.
    let next = 3;
    while (next < pending.length) await answer(next++, ok([svc('a', 'DOWN')]));
    await act(async () => {
      await done;
    });
    expect(outcome).toBe('refreshed');
    expect(ids(result.current.items)).toEqual(['a:DOWN']);
  });
});
