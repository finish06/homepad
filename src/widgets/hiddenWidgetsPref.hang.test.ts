// A save that never answers must not hold back the ones after it. Before this,
// saves went out one after another on a promise chain, so one PATCH that hung
// (no response, no error) left every later change queued behind it, never
// sent, and lost on reload. Here the real saveHiddenWidgets runs against a
// fetch that never settles and ignores its abort signal.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHiddenWidgetsPref, type HiddenWidgetsAccount } from './hiddenWidgetsPref';
import { SAVE_TIMEOUT_MS } from './widgetsInfo';

const member = (hiddenWidgets: string[] = []): HiddenWidgetsAccount => ({ id: 'u1', role: 'member', hiddenWidgets });
const never = () => new Promise<Response>(() => {});
const ok = async () => new Response('{}', { status: 200 });
const sent = (fn: ReturnType<typeof vi.fn>) =>
  fn.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string).hiddenWidgets);

// Lets pending promise callbacks run, without moving the clock.
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('a hung save', () => {
  it('does not stop a later change from reaching the server', async () => {
    fetchMock.mockImplementationOnce(never).mockImplementation(ok);
    const { result } = renderHook(() => useHiddenWidgetsPref(member()));

    act(() => result.current[1](['clock']));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    act(() => result.current[1](['clock', 'weather']));
    await settle();
    // Still one at a time, so the server applies them in order.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await wait(SAVE_TIMEOUT_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sent(fetchMock)[1]).toEqual(['clock', 'weather']);
    // The hung request was given up on, not left open.
    expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true);

    await settle();
    expect(result.current[0]).toEqual(['clock', 'weather']);
    expect(result.current[2]).toBe(false);
  });

  it('sends only the newest list once it gives up (last write wins)', async () => {
    fetchMock.mockImplementationOnce(never).mockImplementation(ok);
    const { result } = renderHook(() => useHiddenWidgetsPref(member()));
    act(() => result.current[1](['clock']));
    act(() => result.current[1](['clock', 'weather']));
    act(() => result.current[1](['clock', 'weather', 'tiles']));
    act(() => result.current[1](['weather', 'tiles']));
    await wait(SAVE_TIMEOUT_MS);
    await settle();
    expect(sent(fetchMock)).toEqual([['clock'], ['weather', 'tiles']]);
    expect(result.current[0]).toEqual(['weather', 'tiles']);
  });

  it('a change made after a hang is sent even when it puts back the first list', async () => {
    fetchMock.mockImplementationOnce(never).mockImplementation(ok);
    const { result } = renderHook(() => useHiddenWidgetsPref(member()));
    act(() => result.current[1](['clock']));
    act(() => result.current[1]([]));
    await wait(SAVE_TIMEOUT_MS);
    await settle();
    // The server may have applied the hung one, so the newest is sent anyway.
    expect(sent(fetchMock)).toEqual([['clock'], []]);
    expect(result.current[0]).toEqual([]);
  });

  it('as the last save, times out, rolls back and says it failed', async () => {
    fetchMock.mockImplementation(never);
    const { result } = renderHook(() => useHiddenWidgetsPref(member()));
    act(() => result.current[1](['clock']));
    await wait(SAVE_TIMEOUT_MS - 1);
    expect(result.current[0]).toEqual(['clock']);
    expect(result.current[2]).toBe(false);
    await wait(1);
    await settle();
    expect(result.current[0]).toEqual([]);
    expect(result.current[2]).toBe(true);

    // The next change is sent, and clears the notice.
    fetchMock.mockImplementation(ok);
    act(() => result.current[1](['weather']));
    expect(result.current[2]).toBe(false);
    await settle();
    expect(sent(fetchMock).at(-1)).toEqual(['weather']);
    expect(result.current[0]).toEqual(['weather']);
  });

  it('an answer that arrives after the hook is gone changes nothing', async () => {
    fetchMock.mockImplementation(never);
    const { result, unmount } = renderHook(() => useHiddenWidgetsPref(member()));
    act(() => result.current[1](['clock']));
    unmount();
    await wait(SAVE_TIMEOUT_MS);
    await settle();
    // No rollback was written to the cache after unmount.
    expect(JSON.parse(localStorage.getItem('homepad:hidden-widgets')!).hidden).toEqual(['clock']);
  });

  it('a sync carrying the list from before a save that is out does not undo the change', async () => {
    let answer: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (answer = r))).mockImplementation(ok);
    const { result, rerender } = renderHook((a: HiddenWidgetsAccount) => useHiddenWidgetsPref(a), {
      initialProps: member(),
    });
    act(() => result.current[1](['health']));
    // An /api/me read from before the PATCH landed.
    rerender(member(['tiles']));
    expect(result.current[0]).toEqual(['health']);
    await act(async () => answer(new Response('{}', { status: 200 })));
    await settle();
    expect(sent(fetchMock)).toEqual([['health']]);
    expect(result.current[0]).toEqual(['health']);
  });

  it('closing the settings clears the failure', async () => {
    fetchMock.mockImplementation(never);
    const { result } = renderHook(() => useHiddenWidgetsPref(member()));
    act(() => result.current[1](['clock']));
    await wait(SAVE_TIMEOUT_MS);
    await settle();
    expect(result.current[2]).toBe(true);
    act(() => result.current[3]());
    expect(result.current[2]).toBe(false);
  });

  it('a later sync from the server clears an old failure', async () => {
    fetchMock.mockImplementation(never);
    const { result, rerender } = renderHook((a: HiddenWidgetsAccount) => useHiddenWidgetsPref(a), {
      initialProps: member(),
    });
    act(() => result.current[1](['clock']));
    await wait(SAVE_TIMEOUT_MS);
    await settle();
    expect(result.current[2]).toBe(true);
    rerender(member(['clock']));
    expect(result.current[0]).toEqual(['clock']);
    expect(result.current[2]).toBe(false);
  });

  it('a rejected save does not strand the change made while it was out', async () => {
    let fail: (e: Error) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((_, rej) => (fail = rej))).mockImplementation(ok);
    const { result } = renderHook(() => useHiddenWidgetsPref(member()));
    act(() => result.current[1](['clock']));
    act(() => result.current[1](['clock', 'tiles']));
    await act(async () => fail(new Error('offline')));
    await settle();
    expect(sent(fetchMock)).toEqual([['clock'], ['clock', 'tiles']]);
    expect(result.current[0]).toEqual(['clock', 'tiles']);
    expect(result.current[2]).toBe(false);
  });
});
