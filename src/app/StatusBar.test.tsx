import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StatusBar from './StatusBar';
import WidgetArea from './WidgetArea';
import { useServicesContext } from '../services';
import { CONTENT_WIDTH } from '../lib/layout';
import type { Service, ServiceStatus } from '../api';

// StatusBar derives purely from useServicesContext(). Mock the context hook so
// each test injects an exact items array (no fetch, no provider plumbing).
vi.mock('../services', () => ({
  useServicesContext: vi.fn(),
}));

const mockedCtx = vi.mocked(useServicesContext);

function svc(status: ServiceStatus, id: string): Service {
  return {
    id,
    slug: id,
    name: id,
    description: '',
    url: 'https://example.com',
    icon: id,
    status,
    favorite: false,
    iconLight: false,
    iconDark: false,
    categoryId: null,
    categoryName: null,
  };
}

function setItems(items: Service[] | null) {
  mockedCtx.mockReturnValue(
    items === null
      ? { items: null, setItems: vi.fn(), lastUpdatedAt: null, recentChanges: [], clearRecentChanges: vi.fn(), refresh: vi.fn(async () => 'refreshed' as const) }
      : { items, setItems: vi.fn(), lastUpdatedAt: null, recentChanges: [], clearRecentChanges: vi.fn(), refresh: vi.fn(async () => 'refreshed' as const) },
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// v15 — StatusBar is now the health summary panel (chips restyled as stacked
// number+label quick-peek buttons; loading/empty/unknown-only now render a panel
// rather than nothing). The count/quick-peek contract below is preserved.
describe('StatusBar chips (health panel)', () => {
  // v15: null items → the loading panel (was: nothing).
  it('renders the loading panel while items is null', () => {
    setItems(null);
    render(<StatusBar />);
    expect(screen.getByTestId('health-led')).toHaveAttribute('data-variant', 'loading');
    expect(screen.getByTestId('health-headline')).toHaveTextContent('Checking services');
  });

  // #386 — the health card edges must line up with the app grid below. The
  // wrapper must NOT add its own horizontal inset (a stray `px-3` made the card
  // 12px narrower per side than the header + grid, which both use CONTENT_WIDTH
  // directly). Named for the observed symptom: edges don't line up with the grid.
  it('health card wrapper adds no horizontal inset beyond the shared frame (#386)', () => {
    setItems([svc('UP', 'u1')]);
    // SPEC-health-widget §4.5 — the health body draws in the widget area,
    // which holds the shared CONTENT_WIDTH frame (and the top spacing).
    const { container } = render(
      <WidgetArea
        visible={{ clock: false, weather: false, health: true, healthDetails: true, tiles: true }}
        info={null}
        canRetry
      />,
    );

    const wrapper = screen.getByTestId('status-bar');
    // No horizontal-padding utility on the wrapper — its only inset is the
    // shared CONTENT_WIDTH frame, identical to the header + app grid.
    for (const el of [wrapper, screen.getByTestId('status-bar-content'), screen.getByTestId('widget-health')]) {
      expect([...el.classList].filter((c) => /^(px|pl|pr)-/.test(c))).toEqual([]);
    }
    // The popover still positions against the wrapper.
    expect(wrapper).toHaveClass('relative');
    // The area's frame is the shared CONTENT_WIDTH (single source of inset).
    for (const cls of CONTENT_WIDTH.split(' ')) {
      expect(container.firstElementChild).toHaveClass(cls);
    }
  });

  // AC-002–AC-005, R4 (#872 review): UNKNOWN now counts in the third chip,
  // "no status" (with not monitored), the same set as the meter's last part.
  it('shows correct counts for a mixed list; UNKNOWN counts in "no status"', () => {
    setItems([
      svc('UP', 'u1'),
      svc('UP', 'u2'),
      svc('UP', 'u3'),
      svc('DOWN', 'd1'),
      svc('DOWN', 'd2'),
      svc('DEGRADED', 'g1'),
      svc('UNKNOWN', 'k1'),
      svc('NOT_MONITORED', 'n1'),
      svc('NOT_MONITORED', 'n2'),
    ]);
    render(<StatusBar />);

    expect(screen.getByTestId('status-bar')).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('status-bar')).toHaveAttribute('aria-label', 'Service status summary');
    const upChip = screen.getByTestId('status-bar-up');
    expect(upChip).toHaveTextContent('3');
    // R4: the count words are lower case, as in the mock ("26 up").
    expect(upChip).toHaveTextContent('up');
    // 2 DOWN + 1 DEGRADED = 3, and the word says it holds both (#872 review)
    const downChip = screen.getByTestId('status-bar-down');
    expect(downChip).toHaveTextContent('3');
    expect(downChip).toHaveTextContent('down or slow');
    const nmChip = screen.getByTestId('status-bar-not-monitored');
    // 2 NOT_MONITORED + 1 UNKNOWN
    expect(nmChip).toHaveTextContent('3');
    expect(nmChip).toHaveTextContent('no status');
  });

  // #872 review: the attention chip names what it holds, as the meter does:
  // only slow apps read "slow", never "down".
  it('the attention chip says slow, down, or down or slow', () => {
    setItems([svc('UP', 'u1'), svc('DEGRADED', 'g1'), svc('DEGRADED', 'g2')]);
    const { unmount } = render(<StatusBar />);
    expect(screen.getByTestId('status-bar-down')).toHaveTextContent(/^2\s*slow$/);
    unmount();
    setItems([svc('UP', 'u1'), svc('DOWN', 'd1')]);
    render(<StatusBar />);
    expect(screen.getByTestId('status-bar-down')).toHaveTextContent(/^1\s*down$/);
  });

  // AC-002: all UP → only the UP chip, no zero-count placeholders.
  it('renders only the UP chip when every service is UP', () => {
    setItems([svc('UP', 'u1'), svc('UP', 'u2')]);
    render(<StatusBar />);

    expect(screen.getByTestId('status-bar-up')).toHaveTextContent('2');
    expect(screen.queryByTestId('status-bar-down')).toBeNull();
    expect(screen.queryByTestId('status-bar-not-monitored')).toBeNull();
  });

  // v15/AC-V15-018: UNKNOWN-only → operational panel with no chips (was: nothing).
  // R4 (#872 review): UNKNOWN services are no longer invisible in the chips;
  // they show as "no status" and can be opened in a peek.
  it('shows an operational panel whose only chip is "no status" when only UNKNOWN', () => {
    setItems([svc('UNKNOWN', 'k1'), svc('UNKNOWN', 'k2')]);
    render(<StatusBar />);
    expect(screen.getByTestId('health-led')).toHaveAttribute('data-variant', 'operational');
    expect(screen.queryByTestId('status-bar-up')).toBeNull();
    expect(screen.queryByTestId('status-bar-down')).toBeNull();
    expect(screen.getByTestId('status-bar-not-monitored')).toHaveTextContent(/^2\s*no status$/);
  });

  // v15/AC-V15-015: zero services → the empty panel (was: nothing).
  it('renders the empty panel for an empty items array', () => {
    setItems([]);
    render(<StatusBar />);
    expect(screen.getByTestId('health-headline')).toHaveTextContent('No services yet');
  });
});

// ---------------------------------------------------------------------------
// v16 — Status Bar Quick-Peek. Each non-empty chip is a <button> that opens a
// popover listing the matching services with links. (AC-001..AC-015)
// ---------------------------------------------------------------------------

// Like svc() but lets a test set a distinct display name + url so popover
// contents (alphabetical order, anchor hrefs) are observable.
function named(status: ServiceStatus, id: string, name: string, url: string): Service {
  return { ...svc(status, id), name, url };
}

describe('StatusBar quick-peek popover', () => {
  // AC-001: a non-empty chip is a real <button>, not a <span>.
  it('renders each status chip as a button (A16-1)', () => {
    setItems([svc('UP', 'u1'), svc('DOWN', 'd1'), svc('NOT_MONITORED', 'n1')]);
    render(<StatusBar />);
    expect(screen.getByTestId('status-bar-up').tagName).toBe('BUTTON');
    expect(screen.getByTestId('status-bar-down').tagName).toBe('BUTTON');
    expect(screen.getByTestId('status-bar-not-monitored').tagName).toBe('BUTTON');
  });

  // AC-014: existing testids and summary text survive the button rewrite.
  it('preserves status-bar testids and counts (A16-2)', () => {
    setItems([svc('UP', 'u1'), svc('DOWN', 'd1'), svc('DEGRADED', 'g1')]);
    render(<StatusBar />);
    expect(screen.getByTestId('status-bar')).toBeInTheDocument();
    expect(screen.getByTestId('status-bar-up')).toHaveTextContent('1');
    // 1 DOWN + 1 DEGRADED = 2
    expect(screen.getByTestId('status-bar-down')).toHaveTextContent('2');
  });

  // AC-002/AC-004/AC-005/AC-015a: clicking DOWN opens a popover listing the
  // DOWN+DEGRADED services (alphabetical) as new-tab anchors to their url.
  it('opens a popover of DOWN/DEGRADED services on DOWN-chip click (A16-3)', async () => {
    const user = userEvent.setup();
    setItems([
      named('UP', 'u1', 'Alpha', 'https://alpha.test'),
      named('DEGRADED', 'g1', 'Zulu', 'https://zulu.test'),
      named('DOWN', 'd1', 'Jellyfin', 'https://jelly.test'),
    ]);
    render(<StatusBar />);

    expect(screen.queryByTestId('status-peek-popover')).toBeNull();
    await user.click(screen.getByTestId('status-bar-down'));

    const pop = screen.getByTestId('status-peek-popover');
    expect(pop).toHaveAttribute('role', 'dialog');
    const links = within(pop).getAllByRole('link');
    // Only the two DOWN/DEGRADED services, sorted by name: Jellyfin, Zulu.
    expect(links).toHaveLength(2);
    expect(links.map((a) => a.textContent)).toEqual(['Jellyfin', 'Zulu']);
    expect(links[0]).toHaveAttribute('href', 'https://jelly.test');
    expect(links[0]).toHaveAttribute('target', '_blank');
    expect(links[0]).toHaveAttribute('rel', 'noreferrer noopener');
    // UP service must not leak into the DOWN popover.
    expect(within(pop).queryByText('Alpha')).toBeNull();
  });

  // AC-011: DOWN and DEGRADED both render a red dot in the popover (not amber).
  // R4 (#872 review): the peek's dots match the meter beside it: DOWN red,
  // DEGRADED (slow) amber.
  it('renders the DOWN dot red and the DEGRADED (slow) dot amber, as the meter does (A16-9)', async () => {
    const user = userEvent.setup();
    setItems([
      named('DOWN', 'd1', 'Jellyfin', 'https://jelly.test'),
      named('DEGRADED', 'g1', 'Zulu', 'https://zulu.test'),
    ]);
    render(<StatusBar />);

    await user.click(screen.getByTestId('status-bar-down'));
    const pop = screen.getByTestId('status-peek-popover');
    const links = within(pop).getAllByRole('link');
    const dotOf = (a: HTMLElement) => a.querySelector('span[aria-hidden]') as HTMLElement;

    const byName = (n: string) => dotOf(links.find((a) => a.textContent?.includes(n))!);
    expect(byName('Jellyfin').className).toContain('bg-danger');
    expect(byName('Zulu').className).toContain('bg-warning');
    expect(byName('Zulu').className).not.toContain('bg-danger');
  });

  // AC-002: clicking the same open chip again closes the popover.
  it('toggles closed when the open chip is re-clicked (A16-4)', async () => {
    const user = userEvent.setup();
    setItems([svc('DOWN', 'd1'), svc('DOWN', 'd2')]);
    render(<StatusBar />);
    const downChip = screen.getByTestId('status-bar-down');

    await user.click(downChip);
    expect(screen.getByTestId('status-peek-popover')).toBeInTheDocument();
    await user.click(downChip);
    expect(screen.queryByTestId('status-peek-popover')).toBeNull();
  });

  // AC-003/AC-015d: clicking a different chip switches the popover (only one open).
  it('switches the popover when a different chip is clicked (A16-5)', async () => {
    const user = userEvent.setup();
    setItems([
      named('UP', 'u1', 'Alpha', 'https://alpha.test'),
      named('NOT_MONITORED', 'n1', 'Router', 'https://router.test'),
    ]);
    render(<StatusBar />);

    await user.click(screen.getByTestId('status-bar-up'));
    let pop = screen.getByTestId('status-peek-popover');
    expect(within(pop).getByText('Alpha')).toBeInTheDocument();

    await user.click(screen.getByTestId('status-bar-not-monitored'));
    // Still exactly one popover, now showing the not-monitored service.
    expect(screen.getAllByTestId('status-peek-popover')).toHaveLength(1);
    pop = screen.getByTestId('status-peek-popover');
    expect(within(pop).getByText('Router')).toBeInTheDocument();
    expect(within(pop).queryByText('Alpha')).toBeNull();
  });

  // AC-008/AC-015b: a mousedown outside the popover closes it.
  it('closes on outside mousedown (A16-6)', async () => {
    const user = userEvent.setup();
    setItems([svc('DOWN', 'd1')]);
    render(<StatusBar />);
    await user.click(screen.getByTestId('status-bar-down'));
    expect(screen.getByTestId('status-peek-popover')).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('status-peek-popover')).toBeNull();
  });

  // AC-009/AC-015c: Escape closes and returns focus to the triggering chip.
  it('closes on Escape and restores focus to the chip (A16-7)', async () => {
    const user = userEvent.setup();
    setItems([svc('DOWN', 'd1')]);
    render(<StatusBar />);
    const downChip = screen.getByTestId('status-bar-down');
    await user.click(downChip);
    expect(screen.getByTestId('status-peek-popover')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('status-peek-popover')).toBeNull();
    expect(downChip).toHaveFocus();
  });

  // AC-013: chip button carries an action-describing aria-label.
  it('gives each chip button an action aria-label (A16-8)', () => {
    setItems([svc('DOWN', 'd1'), svc('DOWN', 'd2')]);
    render(<StatusBar />);
    expect(screen.getByTestId('status-bar-down')).toHaveAttribute(
      'aria-label',
      // R4 (#872 review): label in name, the visible count and word.
      'Show 2 down',
    );
  });
});

// ── SPEC-health-bar-visibility-toggle — per-user bar visibility ──────────────
//
// The preference hides the DISTRIBUTION block (today: chips + meter + legend,
// gated by `showMetrics`) and keeps the verdict — LED, headline, subline. It is
// a prop, seeded by App from the account's showHealthBar, mirroring how
// densityPref reaches AppGrid.
describe('SPEC-health-bar-visibility-toggle — bar visibility', () => {
  const fleet = () => [
    svc('UP', 'a'),
    svc('UP', 'b'),
    svc('DOWN', 'c'),
    svc('NOT_MONITORED', 'd'),
  ];

  it('AC-001 — the bar is visible by default (prop omitted)', () => {
    setItems(fleet());
    render(<StatusBar />);
    expect(screen.getByTestId('health-meter')).toBeInTheDocument();
    expect(screen.getByTestId('status-bar-up')).toBeInTheDocument();
  });

  it('AC-003 — hiding the bar keeps the verdict: LED, headline and subline all remain', () => {
    setItems(fleet());
    render(<StatusBar showDetails={false} />);
    expect(screen.getByTestId('health-led')).toBeInTheDocument();
    expect(screen.getByTestId('health-headline')).toBeInTheDocument();
    expect(screen.getByTestId('health-subline')).toBeInTheDocument();
  });

  it('AC-004/AC-015 — the distribution block is UNMOUNTED, not merely hidden', () => {
    setItems(fleet());
    const { container } = render(<StatusBar showDetails={false} />);
    // Absent from the DOM entirely: a display:none / visibility:hidden element
    // would still be found here, and the bands are focusable, so they must
    // leave the a11y tree rather than linger in it.
    expect(screen.queryByTestId('health-meter')).toBeNull();
    expect(screen.queryByTestId('status-bar-up')).toBeNull();
    expect(container.querySelector('.health-metrics')).toBeNull();
    expect(container.querySelector('.health-legend')).toBeNull();
  });

  it('AC-016 — the counts the bar carried survive in the subline', () => {
    setItems(fleet());
    render(<StatusBar showDetails={false} />);
    const subline = screen.getByTestId('health-subline').textContent ?? '';
    expect(subline).toMatch(/2 online/);
    expect(subline).toMatch(/1 down/);
    expect(subline).toMatch(/1 no status/);
  });

  it('AC-016 — the subline is NOT rewritten while the bar is visible', () => {
    setItems(fleet());
    render(<StatusBar showDetails={true} />);
    const subline = screen.getByTestId('health-subline').textContent ?? '';
    // The bar is on screen carrying the breakdown, so the subline keeps its
    // existing wording — this preference must not change the default view.
    expect(subline).not.toMatch(/2 online/);
    expect(subline).toMatch(/monitored/);
  });

  it('AC-013 — hiding the bar does not disturb the verdict the fleet reports', () => {
    setItems(fleet());
    render(<StatusBar showDetails={false} />);
    // One DOWN service: the LED and headline must still raise it. A display
    // preference may never conceal an outage.
    expect(screen.getByTestId('health-led')).toHaveAttribute('data-variant', 'attention');
    expect(screen.getByTestId('health-headline')).toHaveTextContent(/attention/i);
  });
});

// TASK-503 / AC-013 — the preference is presentational only. It must not touch
// the freshness machinery: the v13 refresh cycle, the staleness verdict, or the
// "Retry now" affordance that re-polls Gatus.
describe('SPEC-health-bar-visibility-toggle — AC-013 refresh cycle untouched', () => {
  const MIN = 60 * 1000;

  function staleCtx(refresh: () => Promise<'refreshed'>) {
    mockedCtx.mockReturnValue({
      items: [svc('UP', 'u1')],
      setItems: vi.fn(),
      lastUpdatedAt: Date.now() - 16 * MIN,
      recentChanges: [],
      clearRecentChanges: vi.fn(),
      refresh,
    });
  }

  it('the STALE verdict and "Retry now" still render with the bar hidden', () => {
    staleCtx(vi.fn(async () => 'refreshed' as const));
    render(<StatusBar showDetails={false} />);
    expect(screen.getByTestId('health-led')).toHaveAttribute('data-variant', 'stale');
    expect(screen.getByTestId('health-retry')).toHaveTextContent('Retry now');
  });

  it('clicking Retry still re-polls exactly once with the bar hidden', async () => {
    const refresh = vi.fn(async () => 'refreshed' as const);
    staleCtx(refresh);
    render(<StatusBar showDetails={false} />);
    await userEvent.click(screen.getByTestId('health-retry'));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('the freshness label survives — hiding the distribution never hides "when"', () => {
    staleCtx(vi.fn(async () => 'refreshed' as const));
    render(<StatusBar showDetails={false} />);
    expect(screen.getByTestId('health-updated')).toBeInTheDocument();
  });
});
