// #977 — a failed FIRST /api/services load is an error, not the empty state.
// Driven through the real ServicesProvider and StatusBar with a fetch stub, so
// a failure means "the behaviour is missing", not a wiring typo.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StatusBar from './StatusBar';
import { ServicesProvider } from '../services';
import type { Service } from '../api';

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

let servicesPayload: Service[];
let servicesStatus: number;

function installFetch(status: number, payload: Service[]) {
  servicesStatus = status;
  servicesPayload = payload;
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/services')) {
      return new Response(servicesStatus === 200 ? JSON.stringify({ services: servicesPayload }) : 'boom', {
        status: servicesStatus,
      });
    }
    return new Response('{}', { status: 200 });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function servicesCalls(fn: ReturnType<typeof vi.fn>): number {
  return fn.mock.calls.filter((c) => String(c[0]).includes('/api/services')).length;
}

function renderPanel(pollMs?: number) {
  return render(
    <ServicesProvider pollMs={pollMs}>
      <StatusBar />
    </ServicesProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('#977 — a first-load 500 shows the health panel error, not "No services yet"', () => {
  it('shows "Couldn\'t load services" with a 44px Retry and no verdict pill', async () => {
    installFetch(500, []);
    renderPanel();
    await waitFor(() => expect(screen.getByTestId('health-headline')).toHaveTextContent("Couldn't load services"));
    expect(screen.queryByText('No services yet')).toBeNull();
    expect(screen.queryByText('Add your first service to get started')).toBeNull();
    // No verdict pill: the panel has no evidence to give a verdict on.
    expect(screen.queryByTestId('health-led')).toBeNull();
    expect(screen.queryByText('Healthy')).toBeNull();
    const retry = screen.getByRole('button', { name: 'Retry' });
    // min-h-11 = 44px, on every pointer (so on a coarse one too).
    expect(retry.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    expect(screen.getByTestId('health-error').closest('[data-variant]')).toHaveAttribute('data-variant', 'error');
  });

  it('a network failure (status 0) on the first load is the same error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    renderPanel();
    await waitFor(() => expect(screen.getByTestId('health-headline')).toHaveTextContent("Couldn't load services"));
    expect(screen.queryByTestId('health-led')).toBeNull();
  });

  it('Retry refetches /api/services and shows the services on success', async () => {
    const fn = installFetch(500, []);
    const u = userEvent.setup();
    renderPanel();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    const before = servicesCalls(fn);
    servicesStatus = 200;
    servicesPayload = [svc('a', 'UP'), svc('b', 'UP')];
    await u.click(retry);
    await waitFor(() => expect(screen.getByTestId('health-headline')).toHaveTextContent('All systems operational'));
    expect(servicesCalls(fn)).toBe(before + 1);
    expect(screen.getByTestId('health-subline')).toHaveTextContent('2 services');
    expect(screen.getByTestId('health-led')).toHaveAttribute('data-variant', 'operational');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('a Retry that fails again keeps the error and the Retry button', async () => {
    const fn = installFetch(500, []);
    const u = userEvent.setup();
    renderPanel();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    await u.click(retry);
    await waitFor(() => expect(servicesCalls(fn)).toBe(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled());
    expect(screen.getByTestId('health-headline')).toHaveTextContent("Couldn't load services");
    expect(screen.queryByText('No services yet')).toBeNull();
  });
});

describe('#977 — a 200 with no services keeps the existing empty copy', () => {
  it('shows "No services yet / Add your first service to get started", with no Retry', async () => {
    installFetch(200, []);
    renderPanel();
    await waitFor(() => expect(screen.getByTestId('health-headline')).toHaveTextContent(/^No services yet$/));
    expect(screen.getByTestId('health-subline')).toHaveTextContent(/^Add your first service to get started$/);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByText("Couldn't load services")).toBeNull();
  });
});

describe('#977 / v13 AC-008 — a later poll failing after a success keeps the last good list', () => {
  it('keeps the two services and shows no error', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const fn = installFetch(200, [svc('a', 'UP'), svc('b', 'DOWN')]);
    renderPanel(1_000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('health-headline')).toHaveTextContent('1 service needs attention');

    servicesStatus = 500;
    servicesPayload = [];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(servicesCalls(fn)).toBe(2);
    expect(screen.getByTestId('health-headline')).toHaveTextContent('1 service needs attention');
    expect(screen.getByTestId('health-subline')).toHaveTextContent('2 services');
    expect(screen.queryByText("Couldn't load services")).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});

describe('#977 r2-4 — a Retry that fails again says so', () => {
  it('announces "Still couldn\'t load services" politely, with the time of the last attempt', async () => {
    installFetch(500, []);
    const u = userEvent.setup();
    renderPanel();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    const live = screen.getByTestId('load-retry-live');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveTextContent(/^$/);
    await u.click(retry);
    await waitFor(() => expect(live).toHaveTextContent(/^Still couldn't load services\. Last tried at \d{1,2}:\d{2}/));
  });
});

describe('#977 r2-5 / r3-1 — overlapping loads: a poll never supersedes a Retry', () => {
  // r3-1 (review 2745) revised this r2-5 case: a status poll sent while the
  // Retry (a baseline load) is out now waits for it instead of discarding it,
  // and runs after it against the Retry's list.
  it('a visibility re-poll during a Retry waits for it; the Retry\'s list lands, then the poll runs', async () => {
    const answers: Array<(r: Response) => void> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        if (!String(input).includes('/api/services')) return Promise.resolve(new Response('{}', { status: 200 }));
        return new Promise<Response>((resolve) => answers.push(resolve));
      }),
    );
    const ok = (list: Service[]) => new Response(JSON.stringify({ services: list }), { status: 200 });
    renderPanel();
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => answers[0](new Response('boom', { status: 500 })));
    const retry = await screen.findByRole('button', { name: 'Retry' });

    fireEvent.click(retry); // load 2: the Retry, still out
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange')); // a poll: deferred
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(answers).toHaveLength(2);

    await act(async () => answers[1](ok([svc('a', 'UP'), svc('b', 'UP'), svc('c', 'UP')])));
    await waitFor(() => expect(screen.getByTestId('health-subline')).toHaveTextContent('3 services'));

    // The deferred poll goes out after the Retry, and merges into its list.
    await waitFor(() => expect(answers).toHaveLength(3));
    await act(async () => answers[2](ok([svc('a', 'UP'), svc('b', 'UP'), svc('c', 'UP')])));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByTestId('health-subline')).toHaveTextContent('3 services');
    expect(screen.getByTestId('health-headline')).toHaveTextContent('All systems operational');
  });
});
