import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import { useRef, useState } from 'react';
import StatusPanel from './StatusPanel';
import type { ClickAction, Service, UptimeCheck } from '../api';

expect.extend(toHaveNoViolations);

// SPEC-tile-status-history §4.2–4.5 — the panel: its name and focus (AC-008,
// AC-024), its sections per state (AC-009, AC-019, AC-020), the check list
// (AC-011), Open app with the tile's own click action (AC-013), the Updated /
// stale line (AC-014), no "Open in Gatus" (AC-033), and jest-axe (TC-012).
// jsdom has no layout: placement, sizes and the phone sheet are the browser
// gate's (tests/browser-gate/status-history.spec.ts).

const NOW = Date.parse('2026-12-05T13:40:00Z');
const at = (min: number) => new Date(NOW - 58_000 - min * 60_000).toISOString();
const twenty: UptimeCheck[] = Array.from({ length: 20 }, (_, i) =>
  i < 14 ? { success: true, timestamp: at((19 - i) * 5), durationMs: 41 } : { success: false, timestamp: at((19 - i) * 5) },
);

function svc(over: Partial<Service> = {}): Service {
  return {
    id: 'sonarr',
    slug: 'sonarr',
    name: 'Sonarr',
    description: '',
    url: 'https://sonarr.test/',
    icon: '',
    status: 'DOWN',
    favorite: false,
    iconLight: false,
    iconDark: false,
    gatus_key: 'media_sonarr',
    uptimeChecks: twenty,
    uptimeWindows: { '24h': 0.972, '7d': 0.991, '30d': 0.996 },
    ...over,
  };
}

// The tile's status button, and the panel the grid would open from it.
function Harness({
  service = svc(),
  role = 'admin',
  lastUpdatedAt = NOW - 20_000,
  onOpenIframe = () => {},
  onClose,
}: {
  service?: Service;
  role?: 'admin' | 'member';
  lastUpdatedAt?: number | null;
  onOpenIframe?: (s: Service) => void;
  onClose?: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" ref={ref} onClick={() => setOpen(true)}>
        Status for Sonarr
      </button>
      <a href="https://next.test">Next tile</a>
      {open && ref.current && (
        <StatusPanel
          service={service}
          role={role}
          degradedMs={1000}
          anchor={ref.current}
          popupId="status-panel-1"
          lastUpdatedAt={lastUpdatedAt}
          onOpenIframe={onOpenIframe}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

async function openPanel(props: Parameters<typeof Harness>[0] = {}) {
  render(<Harness {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Status for Sonarr' }));
  return screen.findByRole('dialog');
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the panel (AC-008, AC-024)', () => {
  it('is a dialog named "{app} status", with focus on its title', async () => {
    const dialog = await openPanel();
    expect(dialog).toHaveAccessibleName('Sonarr status');
    expect(dialog).toHaveAttribute('id', 'status-panel-1');
    const title = within(dialog).getByRole('heading', { name: 'Sonarr' });
    expect(title).toHaveAttribute('tabindex', '-1');
    await vi.waitFor(() => expect(document.activeElement).toBe(title));
  });

  it('Tab goes Close → the check list → Open app', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const dialog = await openPanel();
    await vi.waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }));
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole('region', { name: 'Last 20 checks' }));
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole('link', { name: /Open app/ }));
  });

  it('Escape closes it and focus returns to the status', async () => {
    const onClose = vi.fn();
    await openPanel({ onClose });
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    });
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Status for Sonarr' }));
  });

  it('Close closes it and focus returns to the status', async () => {
    const dialog = await openPanel();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Status for Sonarr' }));
  });

  it('Tab past Open app closes the popover and moves on (AC-025)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const dialog = await openPanel();
    within(dialog).getByRole('link', { name: /Open app/ }).focus();
    await user.tab();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Next tile' }));
  });
});

describe('what it shows (AC-009 – AC-011, AC-014, AC-015)', () => {
  it('a monitored app: status, uptime, response and last check, strip, list, Open app, Updated', async () => {
    const dialog = await openPanel();
    const sections = [...dialog.querySelectorAll('[data-section]')].map((el) => el.getAttribute('data-section'));
    expect(sections).toEqual(['header', 'status', 'uptime', 'meta', 'strip', 'list', 'footer', 'updated']);
    expect(within(dialog).getByTestId('status-panel-word')).toHaveTextContent('✕︎ Down');
    expect(within(dialog).getByTestId('status-panel-detail')).toHaveTextContent('Down for 30 minutes');
    expect(within(dialog).getByTestId('status-panel-uptime')).toHaveTextContent(/24 hours\s*97\.2%.*7 days\s*99\.1%.*30 days\s*99\.6%/);
    expect(within(dialog).getByTestId('status-panel-updated')).toHaveTextContent(/^Updated \d{2}:\d{2}$/);
  });

  it('the list has every check, newest first, in words', async () => {
    const dialog = await openPanel();
    const rows = within(within(dialog).getByRole('list', { name: 'Last 20 checks' })).getAllByRole('listitem');
    expect(rows).toHaveLength(20);
    expect(rows[0]).toHaveTextContent(/Failed\s*—/);
    expect(rows[19]).toHaveTextContent(/Passed\s*41 ms/);
    expect(within(dialog).getByRole('region', { name: 'Last 20 checks' })).toHaveAttribute('tabindex', '0');
  });

  it('the strip is the history meter, named with the summary', async () => {
    const dialog = await openPanel();
    const strip = within(dialog).getByRole('img', { name: 'Last 20 checks: 14 passed, 6 failed; latest failed' });
    expect(strip.querySelectorAll('[data-slot="status-meter-cell"]')).toHaveLength(20);
  });

  it('a missing window shows "—" and says "no data yet"', async () => {
    const dialog = await openPanel({ service: svc({ uptimeWindows: { '24h': 1 } }) });
    const cells = within(dialog).getByTestId('status-panel-uptime');
    expect(within(cells).getByLabelText('7 days: no data yet')).toHaveTextContent('—');
    expect(within(cells).getByLabelText('24 hours: 100%')).toHaveTextContent('100%');
  });

  it('the stale line replaces Updated past the Health card threshold', async () => {
    const dialog = await openPanel({ lastUpdatedAt: NOW - 16 * 60_000 });
    expect(within(dialog).getByTestId('status-panel-updated')).toHaveTextContent('◷︎ Status may be out of date (last updated 16 min ago)');
  });

  it('Not monitored: copy and the hint, no uptime, checks or response sections', async () => {
    const dialog = await openPanel({ service: svc({ status: 'NOT_MONITORED', gatus_key: '', uptimeChecks: [], uptimeWindows: {} }), role: 'member' });
    expect(dialog).toHaveTextContent("homepad doesn't check this app, so there's no history.");
    expect(dialog).toHaveTextContent('An admin can turn on checks for it.');
    const sections = [...dialog.querySelectorAll('[data-section]')].map((el) => el.getAttribute('data-section'));
    expect(sections).toEqual(['header', 'status', 'footer', 'updated']);
  });

  it('Unknown with no checks: its copy and no empty boxes', async () => {
    const dialog = await openPanel({ service: svc({ status: 'UNKNOWN', uptimeChecks: [], uptimeWindows: {} }) });
    expect(dialog).toHaveTextContent("homepad has no result for this app yet. That's normal for a few minutes after a check is added.");
    expect(dialog.querySelector('[data-section="list"]')).toBeNull();
  });

  it('there is no "Open in Gatus" (AC-033)', async () => {
    const dialog = await openPanel();
    expect(dialog.textContent).not.toMatch(/gatus/i);
  });
});

describe('Open app uses the tile click action (AC-013)', () => {
  const cases: [ClickAction, string | null][] = [
    ['new_tab', '_blank'],
    ['same_tab', null],
  ];
  for (const [action, target] of cases) {
    it(`${action}: a link to the app`, async () => {
      const dialog = await openPanel({ service: svc({ clickAction: action }) });
      const open = within(dialog).getByRole('link', { name: /Open app/ });
      expect(open).toHaveAttribute('href', 'https://sonarr.test/');
      if (target) {
        expect(open).toHaveAttribute('target', target);
        expect(open).toHaveAttribute('rel', 'noreferrer noopener');
      } else expect(open).not.toHaveAttribute('target');
    });
  }

  it('iframe: the overlay opens and the panel closes', async () => {
    const onOpenIframe = vi.fn();
    const dialog = await openPanel({ service: svc({ clickAction: 'iframe' }), onOpenIframe });
    fireEvent.click(within(dialog).getByRole('link', { name: /Open app/ }));
    expect(onOpenIframe).toHaveBeenCalledWith(expect.objectContaining({ id: 'sonarr' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('new_tab: the panel closes after the press', async () => {
    const dialog = await openPanel();
    const open = within(dialog).getByRole('link', { name: /Open app/ });
    open.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(open);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('accessibility (TC-012)', () => {
  for (const status of ['UP', 'DEGRADED', 'DOWN', 'NOT_MONITORED', 'UNKNOWN'] as const) {
    it(`${status}: axe finds nothing`, async () => {
      const dialog = await openPanel({ service: svc({ status, responseTimeMs: status === 'DEGRADED' ? 1930 : undefined }) });
      vi.useRealTimers();
      expect(await axe(dialog)).toHaveNoViolations();
    });
  }
});
