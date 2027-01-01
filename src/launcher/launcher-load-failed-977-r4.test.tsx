// #977 round 4 (review 2751) — Ctrl-K while the first load of the apps has
// failed: only the "Couldn't load apps" line with its Retry, never a false
// "No apps … match" for a query; and one live region, holding only words.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import CommandLauncher from './CommandLauncher';
import { LauncherProvider } from './launcher';
import { loadPalette } from './paletteLoader';
import { useServicesContext } from '../services';

vi.mock('../services', () => ({ useServicesContext: vi.fn() }));

beforeAll(async () => {
  await loadPalette();
});
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(useServicesContext).mockReturnValue({
    items: null,
    status: 'error',
    reload: vi.fn(() => Promise.resolve(false)),
  } as unknown as ReturnType<typeof useServicesContext>);
});
afterEach(() => vi.clearAllMocks());

function setup() {
  render(
    <LauncherProvider>
      <CommandLauncher services={[]} role="member" loadState="error" />
    </LauncherProvider>,
  );
  fireEvent.keyDown(document, { key: 'k', metaKey: true });
  return screen.getByTestId('launcher-input') as HTMLInputElement;
}

describe('#977 r4-2 — the launcher after a failed first load', () => {
  it('a typed query shows only the load error with Retry, no "No apps … match"', () => {
    const input = setup();
    fireEvent.change(input, { target: { value: 'plex' } });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('launcher-load-error')).toHaveTextContent("Couldn't load apps");
    expect(within(dialog).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(within(dialog).queryByTestId('launcher-no-results')).toBeNull();
    expect(within(dialog).queryByRole('listbox')).toBeNull();
    expect(dialog.textContent).not.toMatch(/match/i);
    expect(screen.getByTestId('launcher-live').textContent).not.toMatch(/match/i);
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('with no query, no "No apps" empty copy either', () => {
    setup();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByTestId('launcher-no-results')).toBeNull();
    expect(within(dialog).getByTestId('launcher-load-error')).toBeInTheDocument();
  });

  it('the error line has one live region, holding only the message text; the Retry is outside it', () => {
    setup();
    const line = screen.getByTestId('launcher-load-error');
    expect(line).not.toHaveAttribute('role', 'status');
    expect(line).not.toHaveAttribute('aria-live');
    const regions = line.querySelectorAll('[role="status"], [aria-live]');
    expect(regions).toHaveLength(1);
    expect(regions[0].querySelector('button')).toBeNull();
    expect(within(line).getByRole('button', { name: 'Retry' }).closest('[role="status"]')).toBeNull();
  });
});
