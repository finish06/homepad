// #977 round 3 (review 2745) — overlapping /api/services loads. A baseline
// reload (initial load, Retry, after an import) is never superseded by a status
// poll; an answer is dropped only when it is older than the last APPLIED answer
// of the same or a stronger kind; and a superseded call resolves with the
// outcome of the load that won, so its caller reports the truth.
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

const OLD = [svc('a', 'UP'), svc('b', 'UP')];
// What the server holds after a backup import: b deleted, c imported, a down.
const FRESH = [svc('a', 'DOWN'), svc('c', 'UP')];

describe('#977 r3-1 — a baseline reload is never superseded by a status poll', () => {
  it('a poll sent while a reload is out waits for it: the reload\'s fresh list lands, no toasts', async () => {
    const { result } = await mountWith(OLD);
    let reloaded: unknown = undefined;
    let reloadDone: Promise<unknown> = Promise.resolve();
    act(() => {
      reloadDone = result.current.reload!().then((r) => (reloaded = r));
    });
    await flush();
    expect(pending).toHaveLength(2);
    await poll(); // sent during the reload
    await answer(1, ok(FRESH));
    await act(async () => {
      await reloadDone;
    });
    expect(reloaded).toBe(true);
    // The poll still runs (after the reload), against the fresh list.
    await flush();
    expect(pending).toHaveLength(3);
    await answer(2, ok(FRESH));
    expect(ids(result.current.items)).toEqual(ids(FRESH));
    expect(toasts).toEqual([]);
  });

  it.each([
    ['the poll answers first', [1, 2]],
    ['the reload answers first', [2, 1]],
  ] as const)('a reload sent while a poll is out: the fresh list lands, no toasts (%s)', async (_label, order) => {
    const { result } = await mountWith(OLD);
    await poll();
    expect(pending).toHaveLength(2);
    act(() => {
      void result.current.reload!();
    });
    await flush();
    expect(pending).toHaveLength(3);
    const answers: Record<number, Answer> = { 1: ok([svc('a', 'DOWN'), svc('b', 'UP')]), 2: ok(FRESH) };
    for (const i of order) await answer(i, answers[i]);
    expect(ids(result.current.items)).toEqual(ids(FRESH));
    expect(toasts).toEqual([]);
  });

  it('overlapping polls: only the newest answer applies when the older answers last', async () => {
    const { result } = await mountWith([svc('a', 'UP')]);
    await poll();
    await poll();
    expect(pending).toHaveLength(3);
    await answer(2, ok([svc('a', 'DOWN')]));
    await answer(1, ok([svc('a', 'UP')]));
    expect(ids(result.current.items)).toEqual(['a:DOWN']);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toEqual([{ id: 'a', name: 'App a', from: 'UP', to: 'DOWN' }]);
  });
});

describe('#977 r3-2 — refresh() reports the outcome of the load that won', () => {
  it('its poll superseded by a newer poll that applied: "refreshed", and the as_of is kept', async () => {
    const { result } = await mountWith([svc('a', 'UP')]);
    mockedRefresh.mockResolvedValue({ ok: true, status: 200, asOf: '2027-01-01T10:00:00Z' });
    let outcome = '';
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = result.current.refresh().then((o) => (outcome = o));
    });
    await flush();
    expect(pending).toHaveLength(2); // the refresh's GET
    await poll(); // a newer poll
    expect(pending).toHaveLength(3);
    await answer(2, ok([svc('a', 'DOWN')]));
    await answer(1, ok([svc('a', 'UP')]));
    await act(async () => {
      await done;
    });
    expect(outcome).toBe('refreshed');
    expect(ids(result.current.items)).toEqual(['a:DOWN']);
    // The as_of was kept: the same snapshot again is "still-stale", no GET.
    let again = '';
    await act(async () => {
      again = await result.current.refresh();
    });
    expect(again).toBe('still-stale');
    expect(pending).toHaveLength(3);
  });

  it('its poll superseded by a baseline reload: the reload\'s outcome', async () => {
    const { result } = await mountWith([svc('a', 'UP')]);
    mockedRefresh.mockResolvedValue({ ok: true, status: 200, asOf: '2027-01-01T10:05:00Z' });
    let outcome = '';
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = result.current.refresh().then((o) => (outcome = o));
    });
    await flush();
    expect(pending).toHaveLength(2);
    act(() => {
      void result.current.reload!();
    });
    await flush();
    expect(pending).toHaveLength(3);
    await answer(1, ok([svc('a', 'DOWN')]));
    expect(outcome).toBe(''); // still waiting for the reload that won
    await answer(2, ok([svc('a', 'UP'), svc('c', 'UP')]));
    await act(async () => {
      await done;
    });
    expect(outcome).toBe('refreshed');
    expect(ids(result.current.items)).toEqual(['a:UP', 'c:UP']);
    expect(toasts).toEqual([]);
  });
});

describe('#977 r3-3 — a Retry announces only a real failure', () => {
  it('a Retry that failed while a newer reload was out, which then succeeded, says nothing', async () => {
    const { result } = renderHook(() => ({ ctx: useProbe(), retry: useServicesRetry() }), { wrapper });
    await flush();
    await answer(0, fail);
    expect(result.current.ctx.status).toBe('error');
    let retried: Promise<void> = Promise.resolve();
    act(() => {
      retried = result.current.retry.retry(); // R1
    });
    await flush();
    // #977 r4 — one baseline out at a time: an import meanwhile asks for one
    // more after R1 (R2), and R1's caller gets R2's outcome.
    act(() => {
      void result.current.ctx.reload!({ changed: true }); // R2, newer (an import)
    });
    await flush();
    expect(pending).toHaveLength(2);
    await answer(1, fail); // R1 fails, but R2 is still to come
    expect(pending).toHaveLength(3);
    await answer(2, ok([svc('a', 'UP')])); // R2 wins
    await act(async () => {
      await retried;
    });
    expect(result.current.ctx.status).toBe('ready');
    expect(result.current.retry.said).toBe('');
  });

  it('a Retry that really failed again still says so', async () => {
    const { result } = renderHook(() => ({ ctx: useProbe(), retry: useServicesRetry() }), { wrapper });
    await flush();
    await answer(0, fail);
    let retried: Promise<void> = Promise.resolve();
    act(() => {
      retried = result.current.retry.retry();
    });
    await flush();
    await answer(1, fail);
    await act(async () => {
      await retried;
    });
    expect(result.current.ctx.status).toBe('error');
    expect(result.current.retry.said).toMatch(/^Still couldn't load services\. Last tried at /);
  });
});
