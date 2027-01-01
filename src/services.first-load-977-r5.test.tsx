// #977 round 5 — the provider's first-load failure flag, through the real
// ServicesProvider with servicesWithStatus mocked: set only while no load has
// ever succeeded, cleared by the first success (a Retry or a poll), and never
// set by a later failed poll, which keeps the tiles on screen (v13 AC-008).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ServicesProvider, useServicesContext } from './services';
import { servicesWithStatus, type Service } from './api';

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  servicesWithStatus: vi.fn(),
}));

function svc(id: string): Service {
  return {
    id,
    slug: id,
    name: `App ${id}`,
    description: '',
    url: `https://${id}.test`,
    icon: '',
    status: 'UP',
    favorite: false,
    iconLight: false,
    iconDark: false,
  };
}

let ctx: ReturnType<typeof useServicesContext> = null;
function Probe() {
  ctx = useServicesContext();
  return (
    <div>
      <span data-testid="status">{ctx?.status}</span>
      <ul>
        {(ctx?.items ?? []).map((s) => (
          <li key={s.id} data-testid="tile">
            {s.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
const tiles = () => screen.queryAllByTestId('tile').map((t) => t.textContent);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function renderProvider() {
  render(
    <ServicesProvider pollMs={1_000}>
      <Probe />
    </ServicesProvider>,
  );
}

describe('#977 r5-2 — a failed first load, then a successful Retry, shows the services', () => {
  it('the error clears and the tiles show', async () => {
    vi.mocked(servicesWithStatus).mockResolvedValueOnce({ status: 500, services: [] });
    renderProvider();
    await flush();
    expect(screen.getByTestId('status')).toHaveTextContent('error');
    expect(tiles()).toEqual([]);

    vi.mocked(servicesWithStatus).mockResolvedValueOnce({ status: 200, services: [svc('a'), svc('b')] });
    let ok: unknown;
    await act(async () => {
      ok = await ctx!.reload!();
    });
    expect(ok).toBe(true);
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
    expect(tiles()).toEqual(['App a', 'App b']);
  });

  it('a Retry that fails again resolves false and keeps the error (no empty list)', async () => {
    vi.mocked(servicesWithStatus).mockResolvedValue({ status: 500, services: [] });
    renderProvider();
    await flush();
    let ok: unknown;
    await act(async () => {
      ok = await ctx!.reload!();
    });
    expect(ok).toBe(false);
    expect(screen.getByTestId('status')).toHaveTextContent('error');
    expect(ctx!.items).toBeNull();
  });
});

describe('#977 r5-3 — a failed first load, then a successful poll, shows the services', () => {
  it('the poll clears the error and the tiles show', async () => {
    vi.mocked(servicesWithStatus).mockResolvedValueOnce({ status: 500, services: [] });
    renderProvider();
    await flush();
    expect(screen.getByTestId('status')).toHaveTextContent('error');

    vi.mocked(servicesWithStatus).mockResolvedValue({ status: 200, services: [svc('a'), svc('b')] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
    expect(tiles()).toEqual(['App a', 'App b']);
  });
});

describe('#977 r5-4 — a later failed poll keeps the tiles on screen (v13 AC-008)', () => {
  it('no error, the same tiles', async () => {
    vi.mocked(servicesWithStatus).mockResolvedValueOnce({ status: 200, services: [svc('a'), svc('b')] });
    renderProvider();
    await flush();
    expect(tiles()).toEqual(['App a', 'App b']);

    vi.mocked(servicesWithStatus).mockResolvedValue({ status: 500, services: [] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(servicesWithStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
    expect(tiles()).toEqual(['App a', 'App b']);
  });
});
