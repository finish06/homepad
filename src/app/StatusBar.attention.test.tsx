// SPEC-health-triage — the attention row in the health widget: which chips,
// the cap and "+N more", the ticking duration, when the row shows, the
// loading reserve and its cache, and the a11y contract (TC-001, TC-004,
// TC-006, TC-015, TC-016, TC-021, TC-023).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import StatusBar from './StatusBar';
import { useServicesContext } from '../services';
import type { Service, ServiceStatus } from '../api';
import { HEALTH_ATTENTION_KEY } from './healthAttentionCache';

expect.extend(toHaveNoViolations);

vi.mock('../services', () => ({
  useServicesContext: vi.fn(),
}));
const mockedCtx = vi.mocked(useServicesContext);

const NOW = Date.parse('2026-11-29T12:00:00Z');
// Relative to the clock at call time (fake or real).
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

function svc(name: string, status: ServiceStatus, over: Partial<Service> = {}): Service {
  return {
    id: name.toLowerCase(),
    slug: name.toLowerCase(),
    name,
    description: '',
    url: 'https://example.com',
    icon: '',
    status,
    favorite: false,
    iconLight: false,
    iconDark: false,
    categoryId: null,
    categoryName: null,
    ...over,
  };
}
const downFor = (name: string, min: number) =>
  svc(name, 'DOWN', { uptimeChecks: [{ success: true, timestamp: at(min) }, { success: false, timestamp: at(0) }] });

function setItems(items: Service[] | null, lastUpdatedAt: number | null = items ? Date.now() : null) {
  mockedCtx.mockReturnValue({
    items,
    setItems: vi.fn(),
    lastUpdatedAt,
    recentChanges: [],
    clearRecentChanges: vi.fn(),
    refresh: vi.fn(async () => 'refreshed' as const),
  });
}

// The cap reads `(max-width: …)` queries during render; this answers each one
// for a viewport `width` px wide.
function viewport(width: number) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((q: string) => ({
      matches: width <= Number(/max-width:\s*(\d+)px/.exec(q)?.[1] ?? Infinity),
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn(),
    })),
  );
}

const FIVE = [
  downFor('Sonarr', 6),
  downFor('Radarr', 14),
  svc('Immich', 'DEGRADED', { responseTimeMs: 2400 }),
  svc('Plex', 'DEGRADED', { responseTimeMs: 1200 }),
  downFor('Lidarr', 2),
];

const chips = () => screen.queryAllByTestId('health-attention-chip');

beforeEach(() => {
  localStorage.clear();
  viewport(1440);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('which chips (AC-001, TC-001)', () => {
  it('exactly the DOWN and DEGRADED services; chips + more = the headline N', () => {
    setItems([
      svc('Up', 'UP'),
      downFor('Down', 3),
      svc('Slow', 'DEGRADED', { responseTimeMs: 1500 }),
      svc('Unknown', 'UNKNOWN'),
      svc('Idle', 'NOT_MONITORED'),
    ]);
    render(<StatusBar />);
    expect(chips().map((c) => c.dataset.serviceId)).toEqual(['down', 'slow']);
    expect(screen.queryByTestId('health-attention-more')).toBeNull();
    expect(screen.getByTestId('health-headline')).toHaveTextContent('2 services need attention');
  });

  it('a chip press asks to locate that service', () => {
    const onLocate = vi.fn();
    setItems([downFor('Sonarr', 6)]);
    render(<StatusBar onLocate={onLocate} />);
    fireEvent.click(chips()[0]);
    expect(onLocate).toHaveBeenCalledWith('sonarr');
  });
});

describe('the cap and "+N more" (AC-004, TC-004)', () => {
  // #816 (Kare) — the cap follows the width so each named chip keeps room
  // for its name: 1 at 480px and below, 2 at 481–1023px, 3 at 1024px and up.
  for (const [width, n] of [
    [390, 1],
    [480, 1],
    [481, 2],
    [768, 2],
    [1023, 2],
    [1024, 3],
    [1440, 3],
  ] as const)
    it(`${width}px: ${n} named chip${n === 1 ? '' : 's'} and "+${5 - n} more"`, () => {
      viewport(width);
      setItems(FIVE);
      render(<StatusBar />);
      expect(chips().map((c) => c.dataset.serviceId)).toEqual(['lidarr', 'sonarr', 'radarr'].slice(0, n));
      expect(screen.getByTestId('health-attention-more')).toHaveTextContent(`+${5 - n} more`);
    });

  // Review of #797: the store listened to the list that existed when it
  // subscribed. When window.matchMedia is replaced (tests and polyfills do),
  // the new lists' changes must still reach the cap.
  it('follows a rebuilt MediaQueryList: a viewport change still moves the cap', () => {
    // One list per query, all driven by one viewport width.
    function liveMatchMedia() {
      const subs = new Set<() => void>();
      let width = 1440;
      const mm = vi.fn((q: string) => ({
        get matches() {
          return width <= Number(/max-width:\s*(\d+)px/.exec(q)?.[1] ?? Infinity);
        },
        media: q,
        addEventListener: (_: string, cb: () => void) => subs.add(cb),
        removeEventListener: (_: string, cb: () => void) => subs.delete(cb),
      }));
      const resize = (w: number) => {
        width = w;
        subs.forEach((cb) => cb());
        window.dispatchEvent(new Event('resize'));
      };
      return { mm, resize };
    }
    setItems(FIVE);
    const first = liveMatchMedia();
    vi.stubGlobal('matchMedia', first.mm);
    const { rerender } = render(<StatusBar />);
    expect(chips()).toHaveLength(3);
    const second = liveMatchMedia();
    vi.stubGlobal('matchMedia', second.mm);
    rerender(<StatusBar />);
    act(() => second.resize(768));
    expect(chips()).toHaveLength(2);
    act(() => second.resize(390));
    expect(chips()).toHaveLength(1);
    act(() => second.resize(1440));
    expect(chips()).toHaveLength(3);
  });

  it('"+N more" opens the DOWN popover as its own opener; Escape returns focus to it', () => {
    setItems(FIVE);
    render(<StatusBar />);
    const more = screen.getByTestId('health-attention-more');
    const count = screen.getByTestId('status-bar-down');
    fireEvent.click(more);
    const pop = screen.getByTestId('status-peek-popover');
    expect(within(pop).getAllByRole('link')).toHaveLength(5);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(count).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('status-peek-popover')).toBeNull();
    expect(more).toHaveFocus();
  });

  it('opened from the count chip, Escape returns there', () => {
    setItems(FIVE);
    render(<StatusBar />);
    const count = screen.getByTestId('status-bar-down');
    fireEvent.click(count);
    expect(count).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('health-attention-more')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(count).toHaveFocus();
  });

  it('the other trigger takes over an open popover; the opener closes it', () => {
    setItems(FIVE);
    render(<StatusBar />);
    const more = screen.getByTestId('health-attention-more');
    const count = screen.getByTestId('status-bar-down');
    fireEvent.click(more);
    fireEvent.click(count);
    expect(screen.getByTestId('status-peek-popover')).toBeInTheDocument();
    expect(count).toHaveAttribute('aria-expanded', 'true');
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(count);
    expect(screen.queryByTestId('status-peek-popover')).toBeNull();
  });

  it('a "+N more" popover closes when the list falls to the cap, and does not come back by itself', () => {
    setItems(FIVE);
    const { rerender } = render(<StatusBar />);
    fireEvent.click(screen.getByTestId('health-attention-more'));
    expect(screen.getByTestId('status-peek-popover')).toBeInTheDocument();
    setItems(FIVE.slice(0, 3));
    rerender(<StatusBar />);
    expect(screen.queryByTestId('status-peek-popover')).toBeNull();
    setItems(FIVE);
    rerender(<StatusBar />);
    expect(screen.queryByTestId('status-peek-popover')).toBeNull();
    expect(screen.getByTestId('health-attention-more')).toHaveAttribute('aria-expanded', 'false');
  });

  it('a mousedown on "+N more" is not an outside click', () => {
    setItems(FIVE);
    render(<StatusBar />);
    const more = screen.getByTestId('health-attention-more');
    fireEvent.click(more);
    fireEvent.mouseDown(more);
    expect(screen.getByTestId('status-peek-popover')).toBeInTheDocument();
  });
});

describe('the ticking duration (AC-006, TC-006)', () => {
  it('moves from 6m to 7m after 60 s with no fetch', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    setItems([downFor('Sonarr', 6)], NOW);
    render(<StatusBar />);
    expect(chips()[0]).toHaveTextContent('down 6m');
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(chips()[0]).toHaveTextContent('down 7m');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('when the row shows (AC-018, TC-015)', () => {
  it('no row while loading, empty, operational, not monitored or STALE', () => {
    for (const [items, last] of [
      [null, null],
      [[], Date.now()],
      [[svc('Up', 'UP')], Date.now()],
      [[svc('Idle', 'NOT_MONITORED')], Date.now()],
      [[downFor('Sonarr', 6)], Date.now() - 16 * 60_000],
    ] as [Service[] | null, number | null][]) {
      setItems(items, last);
      render(<StatusBar canFilter />);
      expect(screen.queryByTestId('health-attention')).toBeNull();
      expect(screen.queryByTestId('health-attention-only')).toBeNull();
      cleanup();
    }
  });

  it('STALE keeps its verdict and Retry; only the row goes (guard)', () => {
    setItems([downFor('Sonarr', 6)], Date.now() - 16 * 60_000);
    render(<StatusBar canFilter />);
    expect(screen.getByTestId('health-headline')).toHaveTextContent('Status is 16 minutes old');
    expect(screen.getByTestId('health-retry')).toBeInTheDocument();
    expect(screen.queryByTestId('health-attention')).toBeNull();
  });
});

describe('details hidden (AC-019, TC-016)', () => {
  it('the row still shows; the count chips, meter and legend stay unmounted', () => {
    setItems([downFor('Sonarr', 6)]);
    const { container } = render(<StatusBar showDetails={false} canFilter />);
    expect(screen.getByTestId('health-attention')).toBeInTheDocument();
    expect(screen.getByTestId('health-attention-only')).toBeInTheDocument();
    expect(screen.queryByTestId('health-meter')).toBeNull();
    expect(screen.queryByTestId('status-bar-up')).toBeNull();
    expect(container.querySelector('.health-legend')).toBeNull();
  });
});

describe('"Show only these" (AC-011)', () => {
  it('only with canFilter; aria-pressed follows attentionOnly; a press asks for the flip', () => {
    const onAttentionOnly = vi.fn();
    setItems([downFor('Sonarr', 6)]);
    const { rerender } = render(<StatusBar />);
    expect(screen.queryByTestId('health-attention-only')).toBeNull();
    rerender(<StatusBar canFilter attentionOnly={false} onAttentionOnly={onAttentionOnly} />);
    const sw = screen.getByTestId('health-attention-only');
    expect(sw).toHaveAttribute('aria-pressed', 'false');
    expect(sw).toHaveTextContent('Show only these');
    fireEvent.click(sw);
    expect(onAttentionOnly).toHaveBeenCalledWith(true);
    rerender(<StatusBar canFilter attentionOnly onAttentionOnly={onAttentionOnly} />);
    expect(screen.getByTestId('health-attention-only')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('health-attention-only'));
    expect(onAttentionOnly).toHaveBeenLastCalledWith(false);
  });
});

describe('reporting the verdict up (§4.4 "Who decides")', () => {
  it('onVariant gets the variant, on each change', () => {
    const onVariant = vi.fn();
    setItems(null);
    const { rerender } = render(<StatusBar onVariant={onVariant} />);
    expect(onVariant).toHaveBeenLastCalledWith({ variant: 'loading' });
    setItems([downFor('Sonarr', 6), svc('Up', 'UP')]);
    rerender(<StatusBar onVariant={onVariant} />);
    expect(onVariant).toHaveBeenLastCalledWith({ variant: 'attention' });
    setItems([svc('Sonarr', 'UP'), svc('Up', 'UP')]);
    rerender(<StatusBar onVariant={onVariant} />);
    expect(onVariant).toHaveBeenLastCalledWith({ variant: 'operational' });
    const calls = onVariant.mock.calls.length;
    rerender(<StatusBar onVariant={onVariant} />);
    expect(onVariant).toHaveBeenCalledTimes(calls);
  });

  // Review of #797: App reads only the variant, so a change in how many need
  // attention must not report again and re-render all of Home.
  it('a new attention count with the same variant does not report again', () => {
    const onVariant = vi.fn();
    setItems([downFor('Sonarr', 6), svc('Up', 'UP')]);
    const { rerender } = render(<StatusBar onVariant={onVariant} />);
    const calls = onVariant.mock.calls.length;
    setItems([downFor('Sonarr', 6), downFor('Radarr', 3), svc('Up', 'UP')]);
    rerender(<StatusBar onVariant={onVariant} />);
    expect(onVariant).toHaveBeenCalledTimes(calls);
  });
});

describe('the loading reserve and its cache (AC-024, TC-021)', () => {
  const cached = () => JSON.parse(localStorage.getItem(HEALTH_ATTENTION_KEY) ?? 'null');

  it('writes shown:true when the row is drawn, per user', () => {
    setItems([downFor('Sonarr', 6)]);
    render(<StatusBar userId="u1" />);
    expect(cached()).toEqual({ v: 1, user: 'u1', shown: true });
  });

  it('writes when "row shown" changes, not on every poll', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    setItems([downFor('Sonarr', 6)]);
    const { rerender } = render(<StatusBar userId="u1" />);
    for (let i = 0; i < 3; i++) {
      setItems([downFor('Sonarr', 6)], Date.now() + i);
      rerender(<StatusBar userId="u1" />);
    }
    expect(setItem.mock.calls.filter((c) => c[0] === HEALTH_ATTENTION_KEY)).toHaveLength(1);
    setItems([svc('Sonarr', 'UP')]);
    rerender(<StatusBar userId="u1" />);
    expect(setItem.mock.calls.filter((c) => c[0] === HEALTH_ATTENTION_KEY)).toHaveLength(2);
    setItem.mockRestore();
  });

  it('a STALE load with services down writes shown:false, and the next load holds no reserve', () => {
    setItems([downFor('Sonarr', 6)], Date.now() - 16 * 60_000);
    render(<StatusBar userId="u1" />);
    expect(cached()).toEqual({ v: 1, user: 'u1', shown: false });
    cleanup();
    setItems(null);
    render(<StatusBar userId="u1" />);
    expect(screen.queryByTestId('health-attention-reserve')).toBeNull();
  });

  it('while loading, holds the row (hidden, out of the a11y tree) when the cache says shown', () => {
    localStorage.setItem(HEALTH_ATTENTION_KEY, JSON.stringify({ v: 1, user: 'u1', shown: true }));
    setItems(null);
    render(<StatusBar userId="u1" canFilter />);
    const r = screen.getByTestId('health-attention-reserve');
    expect(r).toHaveAttribute('aria-hidden', 'true');
    expect(r).toHaveClass('health-reserve');
    cleanup();
    setItems(null);
    render(<StatusBar userId="u2" canFilter />);
    expect(screen.queryByTestId('health-attention-reserve')).toBeNull();
  });

  it('a storage throw: no reserve and no error', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    setItems(null);
    expect(() => render(<StatusBar userId="u1" />)).not.toThrow();
    expect(screen.queryByTestId('health-attention-reserve')).toBeNull();
    vi.restoreAllMocks();
  });
});

// #819 (Kare) — the subline holds the height of this user's last loaded
// subline, not the worst case, so a one-line subline leaves no blank line on a
// phone. The worst case is only for a first visit.
describe("the subline holds the user's last loaded subline (#819)", () => {
  const SUBLINE_KEY = 'homepad:health-subline';
  const WORST = '000 services across 00 groups · 000 monitored';
  const reserve = () => screen.getByTestId('health-subline').getAttribute('data-reserve');

  it('a loaded subline is cached for this user', () => {
    setItems([svc('Sonarr', 'UP'), downFor('Radarr', 6)]);
    render(<StatusBar userId="u1" />);
    expect(JSON.parse(localStorage.getItem(SUBLINE_KEY) ?? 'null')).toEqual({
      v: 1,
      user: 'u1',
      text: '2 services across 1 group · 2 monitored',
    });
  });

  it('nothing is cached while loading, or without a user', () => {
    setItems(null);
    render(<StatusBar userId="u1" />);
    cleanup();
    setItems([svc('Sonarr', 'UP')]);
    render(<StatusBar />);
    expect(localStorage.getItem(SUBLINE_KEY)).toBeNull();
  });

  it('the next load holds the cached subline, loading and loaded', () => {
    localStorage.setItem(SUBLINE_KEY, JSON.stringify({ v: 1, user: 'u1', text: '7 services across 4 groups · 7 monitored' }));
    setItems(null);
    const { rerender } = render(<StatusBar userId="u1" />);
    expect(reserve()).toBe('7 services across 4 groups · 7 monitored');
    // Held for the whole visit, so the loaded card is the loading card's height.
    setItems([svc('Sonarr', 'UP')]);
    rerender(<StatusBar userId="u1" />);
    expect(reserve()).toBe('7 services across 4 groups · 7 monitored');
  });

  it("a first visit, another user's entry or a bad one holds the worst case", () => {
    setItems(null);
    render(<StatusBar userId="u1" />);
    expect(reserve()).toBe(WORST);
    cleanup();
    localStorage.setItem(SUBLINE_KEY, JSON.stringify({ v: 1, user: 'u2', text: '7 services' }));
    render(<StatusBar userId="u1" />);
    expect(reserve()).toBe(WORST);
    cleanup();
    for (const bad of ['{nope', JSON.stringify({ v: 1, user: 'u1', text: '' }), JSON.stringify({ v: 2, user: 'u1', text: 'x' })]) {
      localStorage.setItem(SUBLINE_KEY, bad);
      render(<StatusBar userId="u1" />);
      expect(reserve()).toBe(WORST);
      cleanup();
    }
  });
});

describe('accessibility (AC-026, AC-027, AC-028, TC-023)', () => {
  it('a list of buttons named "Go to {name}, {state in words}"; the short state is aria-hidden', () => {
    setItems([
      downFor('Sonarr', 6),
      svc('Immich', 'DEGRADED', { responseTimeMs: 2400 }),
    ]);
    render(<StatusBar canFilter />);
    const list = screen.getByRole('list', { name: 'Services that need attention' });
    const buttons = within(list).getAllByRole('button');
    expect(buttons.map((b) => b.textContent && b.getAttribute('title'))).toEqual(['Sonarr', 'Immich']);
    expect(screen.getByRole('button', { name: 'Go to Sonarr, down for 6 minutes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to Immich, slow, 2.4 seconds' })).toBeInTheDocument();
    const state = chips()[0].querySelector('.health-attention-state')!;
    expect(state).toHaveAttribute('aria-hidden', 'true');
    expect(state).toHaveTextContent('down 6m');
  });

  it('"+N more" reads "and N more"; the row is aria-live off', () => {
    setItems(FIVE);
    render(<StatusBar />);
    expect(screen.getByRole('button', { name: 'and 2 more' })).toBeInTheDocument();
    expect(screen.getByTestId('health-attention')).toHaveAttribute('aria-live', 'off');
  });

  it('tab order: count chips, then chips, "+N more", the switch (AC-029)', () => {
    setItems(FIVE);
    const { container } = render(<StatusBar canFilter attentionOnly={false} onAttentionOnly={vi.fn()} />);
    const order = Array.from(container.querySelectorAll('button')).map((b) => b.dataset.testid);
    expect(order).toEqual([
      'status-bar-down',
      'health-attention-chip',
      'health-attention-chip',
      'health-attention-chip',
      'health-attention-more',
      'health-attention-only',
    ]);
  });

  it('no axe violations: attention, more than the cap, details hidden, filter on, kid', async () => {
    for (const el of [
      <StatusBar key="a" canFilter attentionOnly={false} onAttentionOnly={vi.fn()} />,
      <StatusBar key="b" showDetails={false} canFilter attentionOnly onAttentionOnly={vi.fn()} />,
      <StatusBar key="c" canRetry={false} />,
    ]) {
      setItems(FIVE);
      const { container } = render(el);
      expect(await axe(container)).toHaveNoViolations();
      cleanup();
    }
  });
});

describe('focus when the row unmounts on its own (AC-029a)', () => {
  it('focus inside the row moves to the headline when attention reaches 0', () => {
    setItems([downFor('Sonarr', 6)]);
    const { rerender } = render(<StatusBar canFilter attentionOnly onAttentionOnly={vi.fn()} />);
    screen.getByTestId('health-attention-only').focus();
    setItems([svc('Sonarr', 'UP')]);
    rerender(<StatusBar canFilter attentionOnly onAttentionOnly={vi.fn()} />);
    const h = screen.getByTestId('health-headline');
    expect(h).toHaveAttribute('tabindex', '-1');
    expect(h).toHaveFocus();
    expect(h).toHaveTextContent('All systems operational');
  });

  it('the focused chip goes and the row stays: focus moves to the first chip', () => {
    setItems([downFor('Sonarr', 6), downFor('Radarr', 10), downFor('Lidarr', 2)]);
    const { rerender } = render(<StatusBar />);
    screen.getByRole('button', { name: /Go to Sonarr/ }).focus();
    setItems([svc('Sonarr', 'UP'), downFor('Radarr', 10), downFor('Lidarr', 2)]);
    rerender(<StatusBar />);
    expect(screen.getByRole('button', { name: /Go to Lidarr/ })).toHaveFocus();
  });

  it('"+N more" goes when the count falls to the cap: focus moves to the first chip', () => {
    setItems(FIVE);
    const { rerender } = render(<StatusBar />);
    screen.getByTestId('health-attention-more').focus();
    setItems(FIVE.slice(0, 3));
    rerender(<StatusBar />);
    expect(chips()[0]).toHaveFocus();
  });

  it('focus that left the row (blank-space click) is not pulled back when a chip goes', async () => {
    setItems([downFor('Sonarr', 6), downFor('Radarr', 10), downFor('Lidarr', 2)]);
    const { rerender } = render(<StatusBar />);
    const sonarr = screen.getByRole('button', { name: /Go to Sonarr/ });
    sonarr.focus();
    sonarr.blur();
    await Promise.resolve();
    setItems([svc('Sonarr', 'UP'), downFor('Radarr', 10), downFor('Lidarr', 2)]);
    rerender(<StatusBar />);
    expect(document.body).toHaveFocus();
  });

  it('focus elsewhere is not moved', () => {
    setItems([downFor('Sonarr', 6)]);
    const { rerender } = render(
      <>
        <button type="button">elsewhere</button>
        <StatusBar />
      </>,
    );
    screen.getByRole('button', { name: 'elsewhere' }).focus();
    setItems([svc('Sonarr', 'UP')]);
    rerender(
      <>
        <button type="button">elsewhere</button>
        <StatusBar />
      </>,
    );
    expect(screen.getByRole('button', { name: 'elsewhere' })).toHaveFocus();
  });
});
