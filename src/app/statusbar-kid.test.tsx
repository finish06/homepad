import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import StatusBar from './StatusBar';
import { useServicesContext } from '../services';
import type { Service } from '../api';

// SPEC-kid-accounts (TASK-405) — POST /api/status/refresh is kid-forbidden
// (server.go), so a kid's panel must not offer "Retry now": the button would
// only ever 403. canRetry={false} keeps the stale verdict and drops the action.

vi.mock('../services', () => ({ useServicesContext: vi.fn() }));

const UP: Service = {
  id: 'a', slug: 'a', name: 'a', description: '', url: 'https://a.test', icon: '', status: 'UP',
  favorite: false, iconLight: false, iconDark: false, categoryId: null, categoryName: null,
};

function stale() {
  vi.mocked(useServicesContext).mockReturnValue({
    items: [UP],
    setItems: vi.fn(),
    lastUpdatedAt: Date.now() - 16 * 60_000,
    recentChanges: [],
    clearRecentChanges: vi.fn(),
    refresh: vi.fn(async () => 'refreshed' as const),
  });
}

afterEach(() => vi.clearAllMocks());

describe('StatusBar canRetry', () => {
  it('without canRetry the stale verdict stands but "Retry now" is gone', () => {
    stale();
    render(<StatusBar canRetry={false} />);
    expect(screen.getByTestId('health-led')).toHaveAttribute('data-variant', 'stale');
    expect(screen.queryByTestId('health-retry')).toBeNull();
  });

  it('defaults to offering Retry now (AC-018: unchanged for adults)', () => {
    stale();
    render(<StatusBar />);
    expect(screen.getByTestId('health-retry')).toBeInTheDocument();
  });
});

// SPEC-health-triage AC-020, TC-017 — a kid with health shown gets chips and
// locate, but no "Show only these" (OQ-9): the kid shell never passes canFilter.
describe('kid attention row', () => {
  it('chips without the switch', () => {
    vi.mocked(useServicesContext).mockReturnValue({
      items: [{ ...UP, id: 'b', name: 'b', status: 'DOWN' }],
      setItems: vi.fn(),
      lastUpdatedAt: Date.now(),
      recentChanges: [],
      clearRecentChanges: vi.fn(),
      refresh: vi.fn(async () => 'refreshed' as const),
    });
    const onLocate = vi.fn();
    render(<StatusBar canRetry={false} onLocate={onLocate} />);
    screen.getByTestId('health-attention-chip').click();
    expect(onLocate).toHaveBeenCalledWith('b');
    expect(screen.queryByTestId('health-attention-only')).toBeNull();
  });
});
