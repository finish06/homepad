import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChangelogOverlay, { chipClass, type Changelog } from './ChangelogOverlay';

// v15 §2 chip colour table — the canonical four types plus the unknown
// fallback. SPEC-design-system-v2-migration R10: each type is a v2 status
// family (was an rgba tint per type).
const CHIP_FAMILY: Record<string, string> = {
  feature: 'success',
  enhancement: 'info',
  'bug-fix': 'warning',
  security: 'danger',
};

const DATA: Changelog = {
  pending: [{ type: 'feature', text: 'Version badge + changelog overlay' }],
  versions: [
    {
      version: '14.0.0',
      date: '2026-06-23',
      changes: [
        { type: 'feature', text: 'A new feature' },
        { type: 'enhancement', text: 'A refinement' },
        { type: 'bug-fix', text: 'A squashed bug' },
        { type: 'security', text: 'A hardening' },
        { type: 'mystery' as never, text: 'An unknown type' },
      ],
    },
  ],
};

const EMPTY_PENDING: Changelog = {
  pending: [],
  versions: DATA.versions,
};

describe('ChangelogOverlay (v15)', () => {
  // AC-021(a)
  it('renders the dialog without crashing when open', () => {
    render(<ChangelogOverlay open onClose={() => {}} data={DATA} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByText('Changelog')).toBeInTheDocument();
  });

  it('renders nothing when closed', () => {
    render(<ChangelogOverlay open={false} onClose={() => {}} data={DATA} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  // AC-021(b) / AC-016 — four canonical chip colors + neutral unknown fallback.
  it('gives each of the four canonical types its own v2 status family', () => {
    for (const [type, family] of Object.entries(CHIP_FAMILY)) {
      expect(chipClass(type).split(' ')).toEqual([`border-${family}-border`, `bg-${family}-subtle`, `text-${family}-subtle-foreground`]);
    }
  });

  it('falls back to a neutral muted chip for an unknown type (no crash)', () => {
    expect(chipClass('totally-made-up')).toBe('border-border bg-secondary text-secondary-foreground');
    // and the unknown entry still renders rather than being hidden
    render(<ChangelogOverlay open onClose={() => {}} data={DATA} />);
    // select the released version so its rows (incl. the unknown) show
    return userEvent.click(screen.getByRole('button', { name: /14\.0\.0/ })).then(() => {
      expect(screen.getByText('An unknown type')).toBeInTheDocument();
    });
  });

  // AC-021(c) / AC-013
  it('shows "Nothing queued yet." when pending is empty', async () => {
    const user = userEvent.setup();
    render(<ChangelogOverlay open onClose={() => {}} data={EMPTY_PENDING} />);
    await user.click(screen.getByRole('button', { name: /pending next release/i }));
    expect(screen.getByText('Nothing queued yet.')).toBeInTheDocument();
  });

  // AC-021(d) / AC-012 — pending entries render, and are the default selection.
  it('renders pending entries and defaults to the pending bucket on open', () => {
    render(<ChangelogOverlay open onClose={() => {}} data={DATA} />);
    expect(screen.getByText('Version badge + changelog overlay')).toBeInTheDocument();
  });

  // AC-009 — Escape closes and calls onClose.
  it('closes on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ChangelogOverlay open onClose={onClose} data={DATA} />);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
