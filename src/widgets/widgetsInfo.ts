// SPEC-status-widgets §7.3 — the session read of the info widgets (clock,
// weather, health, web search), plus the one small fetch helper the widget modules
// share. Kept apart from ../api on purpose: many suites replace ../api with a
// factory mock, and a module those mocks don't know about must not break them.

export type WeatherCondition = 'clear' | 'partly_cloudy' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'storm';

export type WidgetsInfo = {
  clock: { enabled: boolean; hour12: boolean | null };
  weather: {
    enabled: boolean;
    state: 'loading' | 'ok' | 'stale' | 'error';
    asOf: string | null;
    place: string;
    units: 'c' | 'f';
    temp?: number;
    high?: number;
    low?: number;
    condition?: WeatherCondition;
    isDay?: boolean;
  };
  // SPEC-health-widget §4.3 — the household switch for health. Optional: an
  // 18.7 API sends none, and then health counts as on (AC-018).
  health?: { enabled: boolean };
  // `kids` is present for an admin session only (the kid web-search switch).
  search: { enabled: boolean; name: string; url: string; kids?: boolean };
};

export type Call = { status: number; data: unknown };

// call — JSON in, JSON out. A network failure is status 0, never a throw, so
// every caller has one failure path. With timeoutMs, a request with no answer
// by then is aborted and reads as status 0 too; one whose status arrived but
// whose body is still coming keeps that status, with no data. The limit
// doesn't depend on fetch honouring the abort, so a caller that waits on
// call() can never wait forever.
export async function call(
  path: string,
  method = 'GET',
  body?: unknown,
  opts: { timeoutMs?: number } = {},
): Promise<Call> {
  const init: RequestInit = { method, credentials: 'include' };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const ctrl = opts.timeoutMs ? new AbortController() : null;
  if (ctrl) init.signal = ctrl.signal;
  let status = 0;
  const run = (async (): Promise<Call> => {
    try {
      const res = await fetch(path, init);
      status = res.status;
      let data: unknown = null;
      try {
        data = await res.json();
      } catch {
        /* empty or non-JSON body */
      }
      return { status: res.status, data };
    } catch {
      return { status: 0, data: null };
    }
  })();
  if (!ctrl) return run;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<Call>((resolve) => {
    timer = setTimeout(() => {
      ctrl.abort();
      resolve({ status, data: null });
    }, opts.timeoutMs);
  });
  try {
    return await Promise.race([run, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

// fetchWidgetsInfo — null on any failure or an unexpected shape, which every
// consumer treats as "all off": the strip never shows an error to viewers.
export async function fetchWidgetsInfo(): Promise<WidgetsInfo | null> {
  const { status, data } = await call('/api/widgets/info');
  const d = data as Partial<WidgetsInfo> | null;
  if (status !== 200 || !d || !d.clock || !d.weather || !d.search) return null;
  return d as WidgetsInfo;
}

// How long a hidden-widgets save may take before it counts as failed. Saves go
// out one at a time, so without a limit one that never answers would hold
// back every later change.
export const SAVE_TIMEOUT_MS = 10_000;

// saveHiddenWidgets — PATCH /api/me {hiddenWidgets}, the whole list
// (SPEC-health-widget §4.3); true on 200. False on any failure, including no
// answer within SAVE_TIMEOUT_MS.
export async function saveHiddenWidgets(hidden: readonly string[]): Promise<boolean> {
  return (await call('/api/me', 'PATCH', { hiddenWidgets: hidden }, { timeoutMs: SAVE_TIMEOUT_MS })).status === 200;
}
