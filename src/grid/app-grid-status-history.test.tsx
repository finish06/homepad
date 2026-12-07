import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppGrid from './AppGrid';
import type { Category, Service, UptimeCheck } from '../api';
import * as api from '../api';
import type { TileDensity } from './tileDensity';

// SPEC-tile-status-history — the trigger on the tile (AC-001, 003, 006, 007,
// 032) and the slow cells in the tile's strip (AC-037). Rendered through
// AppGrid, as a person sees it. The panel itself has its own suite
// (status-panel.test.tsx); here it is a stand-in that records what it was
// opened with, and whether its chunk was ever imported.

const panel = vi.hoisted(() => ({ imported: vi.fn(), rendered: vi.fn() }));
vi.mock('./StatusPanel', () => {
  panel.imported();
  return {
    default: (props: { service: Service; onClose: () => void; popupId: string }) => {
      panel.rendered(props.service.name);
      return (
        <div role="dialog" id={props.popupId} aria-label={`${props.service.name} status`} data-testid="status-panel-stub">
          <button type="button" onClick={props.onClose}>
            Close
          </button>
        </div>
      );
    },
  };
});

vi.mock('../api', () => ({
  categories: vi.fn(),
  services: vi.fn(),
  saveCategoryWidth: vi.fn(),
  setCategoryOrder: vi.fn(),
  createCategory: vi.fn(),
  setFavorite: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  getCollapsedCategories: vi.fn(),
  setCollapsedCategories: vi.fn(),
}));

const NOW = Date.parse('2026-12-05T13:40:00Z');
const at = (min: number) => new Date(NOW - 58_000 - min * 60_000).toISOString();
const CHECKS: UptimeCheck[] = [
  { success: true, timestamp: at(15), durationMs: 41 },
  { success: true, timestamp: at(10), durationMs: 1930, slow: true },
  { success: true, timestamp: at(5), durationMs: 44 },
  { success: false, timestamp: at(0) },
];

const svc = (id: string, name: string, over: Partial<Service> = {}): Service => ({
  id,
  name,
  categoryId: 'c1',
  slug: id,
  description: '',
  url: `https://${id}.test`,
  icon: '',
  status: 'UP',
  favorite: false,
  iconLight: false,
  iconDark: false,
  gatus_key: id,
  ...over,
});

const cat: Category = { id: 'c1', name: 'Media', sortIndex: 0, gridWidth: 8 };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.mocked(api.categories).mockResolvedValue([cat]);
  vi.mocked(api.services).mockResolvedValue([
    svc('sonarr', 'Sonarr', { status: 'DOWN', uptimeChecks: CHECKS }),
    svc('radarr', 'Radarr', { status: 'UP', responseTimeMs: 41, uptimeChecks: CHECKS.slice(0, 3) }),
  ]);
  vi.mocked(api.getCollapsedCategories).mockResolvedValue([]);
  vi.mocked(api.setFavorite).mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function renderGrid(props: { density?: TileDensity; isKid?: boolean; editMode?: boolean; isAdmin?: boolean } = {}) {
  const r = render(
    <AppGrid
      isAdmin={props.isAdmin ?? false}
      isKid={props.isKid}
      editMode={props.editMode}
      density={props.density ?? 'compact'}
      statusDegradedMs={1000}
    />,
  );
  await screen.findAllByTestId('tool-link');
  return r;
}

const wrapOf = (name: string) => screen.getByRole('link', { name }).closest('.app-grid-tool-wrap') as HTMLElement;
const statusButton = (name: string) => within(wrapOf(name)).queryByRole('button', { name: /^Status for / });

describe('the status is a button (AC-001, AC-003)', () => {
  for (const density of ['large', 'compact', 'list'] as const) {
    it(`${density}: a <button> sibling of the tile link, never inside it`, async () => {
      await renderGrid({ density });
      const btn = statusButton('Sonarr');
      expect(btn).not.toBeNull();
      expect(btn!.tagName).toBe('BUTTON');
      const link = screen.getByRole('link', { name: 'Sonarr' });
      expect(link.contains(btn)).toBe(false);
      expect(btn!.parentElement?.closest('a')).toBeNull();
    });
  }

  it('is named "Status for {app}: {word}" plus the detail, and says it opens a dialog', async () => {
    await renderGrid();
    const btn = statusButton('Sonarr')!;
    // The newest pass is the check before the failure: 5 min 58 s ago.
    expect(btn).toHaveAccessibleName('Status for Sonarr: Down, 5 minutes');
    expect(btn).toHaveAttribute('aria-haspopup', 'dialog');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(btn).not.toHaveAttribute('aria-controls');
    expect(statusButton('Radarr')).toHaveAccessibleName('Status for Radarr: Online, 41 ms');
  });

  it('on Compact and List the button holds the status line and the strip', async () => {
    await renderGrid({ density: 'compact' });
    const btn = statusButton('Sonarr')!;
    expect(within(btn).getByTestId('tile-statusline')).toBeTruthy();
    expect(within(btn).getByTestId('uptime-sparkline')).toBeTruthy();
    // The link keeps only a hidden placeholder of the same size.
    const link = screen.getByRole('link', { name: 'Sonarr' });
    expect(within(link).queryByTestId('tile-statusline')).toBeNull();
    expect(link.querySelector('.app-grid-tool-statusslot')).not.toBeNull();
    expect(link.querySelector('.app-grid-tool-statusslot')).toHaveAttribute('aria-hidden', 'true');
  });

  it('a press opens the panel for that app and sets aria-expanded / aria-controls', async () => {
    await renderGrid();
    fireEvent.click(statusButton('Sonarr')!);
    const dialog = await screen.findByTestId('status-panel-stub');
    expect(dialog).toHaveAccessibleName('Sonarr status');
    const btn = statusButton('Sonarr')!;
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(btn).toHaveAttribute('aria-controls', dialog.id);
    // AC-002 — the press never reached the link.
    expect(panel.rendered).toHaveBeenLastCalledWith('Sonarr');
  });

  it('one panel at a time (D-8): opening another closes the first', async () => {
    await renderGrid();
    fireEvent.click(statusButton('Sonarr')!);
    await screen.findByTestId('status-panel-stub');
    fireEvent.click(statusButton('Radarr')!);
    await waitFor(() => expect(screen.getByTestId('status-panel-stub')).toHaveAccessibleName('Radarr status'));
    expect(screen.getAllByTestId('status-panel-stub')).toHaveLength(1);
    expect(statusButton('Sonarr')).toHaveAttribute('aria-expanded', 'false');
  });

  it('a second press on the same status closes it', async () => {
    await renderGrid();
    fireEvent.click(statusButton('Sonarr')!);
    await screen.findByTestId('status-panel-stub');
    fireEvent.click(statusButton('Sonarr')!);
    await waitFor(() => expect(screen.queryByTestId('status-panel-stub')).toBeNull());
  });
});

describe('the panel closes when its status button goes away', () => {
  it('a density change swaps the button: the panel anchored to the old one closes', async () => {
    const { rerender } = await renderGrid({ density: 'compact' });
    fireEvent.click(statusButton('Sonarr')!);
    await screen.findByTestId('status-panel-stub');
    rerender(<AppGrid isAdmin={false} density="large" statusDegradedMs={1000} />);
    await waitFor(() => expect(screen.queryByTestId('status-panel-stub')).toBeNull());
    expect(statusButton('Sonarr')).toHaveAttribute('aria-expanded', 'false');
  });

  it('arranging makes the status inert and closes the panel', async () => {
    const { rerender } = await renderGrid({ density: 'large' });
    fireEvent.click(statusButton('Sonarr')!);
    await screen.findByTestId('status-panel-stub');
    rerender(<AppGrid isAdmin={false} editMode density="large" statusDegradedMs={1000} />);
    await waitFor(() => expect(screen.queryByTestId('status-panel-stub')).toBeNull());
  });
});

describe('tab order (AC-007)', () => {
  it('one tab stop per tile, right after the tile link', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await renderGrid();
    screen.getByRole('link', { name: 'Sonarr' }).focus();
    await user.tab();
    expect(document.activeElement).toBe(statusButton('Sonarr'));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Radarr' }));
  });

  it('a tile with a favorite ★ indicator still adds only the one stop', async () => {
    vi.mocked(api.services).mockResolvedValue([svc('sonarr', 'Sonarr', { favorite: true }), svc('radarr', 'Radarr')]);
    await renderGrid();
    // The original, not its copy in the Favorites box (which has its own).
    const wrap = document.querySelector('.app-grid-tool-wrap[data-service-id="sonarr"]:not([data-favorite-copy])') as HTMLElement;
    const tabbable = wrap.querySelectorAll('a[href], button:not([tabindex="-1"])');
    // Favorites box copies render their own wrap; this is the original.
    expect([...tabbable].map((el) => el.tagName)).toEqual(['A', 'BUTTON']);
  });
});

describe('inert while arranging (AC-006, D-7)', () => {
  for (const density of ['large', 'compact'] as const) {
    it(`${density}: no button, no tab stop; the symbol is drawn as before`, async () => {
      await renderGrid({ editMode: true, isAdmin: true, density });
      expect(statusButton('Sonarr')).toBeNull();
      const mark = within(wrapOf('Sonarr')).getByTestId('tile-status');
      expect(mark.tagName).toBe('SPAN');
      expect(mark).toHaveAttribute('role', 'img');
      if (density === 'compact') {
        // The line and strip are back in the link, as in 18.15.1.
        const link = screen.getByRole('link', { name: 'Sonarr' });
        expect(within(link).getByTestId('tile-statusline')).toBeTruthy();
      }
    });
  }
});

describe('slow checks in the tile strip (AC-037)', () => {
  it('a slow pass is an amber cell named "Slow · 1.9 s – …"', async () => {
    await renderGrid({ density: 'large' });
    const cells = within(wrapOf('Sonarr')).getAllByTestId('uptime-dot');
    expect(cells.map((c) => c.getAttribute('data-state'))).toEqual(['ok', 'slow', 'ok', 'down']);
    expect(cells[1].getAttribute('aria-label')).toMatch(/^Slow · 1\.9 s – [A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2}$/);
    expect(cells[0].getAttribute('aria-label')).toMatch(/^Passed · 41 ms – /);
    expect(cells[3].getAttribute('aria-label')).toMatch(/^Failed – [A-Z]/);
  });

  it("a cell's tooltip says what its label says", async () => {
    await renderGrid({ density: 'large' });
    const cells = within(wrapOf('Sonarr')).getAllByTestId('uptime-dot');
    const cases = [
      [0, '✓\uFE0E', 'Passed · 41 ms'],
      [1, '▲\uFE0E', 'Slow · 1.9 s'],
      [3, '✕\uFE0E', 'Failed'],
    ] as const;
    for (const [i, mark, words] of cases) {
      fireEvent.mouseEnter(cells[i]);
      const tip = within(wrapOf('Sonarr'));
      // The time is drawn only for a valid stamp; the label drops it the same way.
      const time = tip.queryByTestId('uptime-tooltip-time')?.textContent ?? '';
      // Exactly the label's words, behind the panel's mark, then the time.
      expect(tip.getByTestId('uptime-tooltip-result').textContent).toBe(`${mark} ${words}`);
      expect(cells[i].getAttribute('aria-label')).toBe(time ? `${words} – ${time}` : words);
      fireEvent.mouseLeave(cells[i]);
    }
  });

  it('the strip in words counts the slow checks', async () => {
    await renderGrid({ density: 'large' });
    const link = screen.getByRole('link', { name: 'Sonarr' });
    expect(link).toHaveAccessibleDescription('Last 4 checks: 2 up, 1 slow, 1 down');
  });
});
