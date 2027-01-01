// #977 round 5 — Ctrl-K while the first load of the apps has failed keeps
// everything that does not need the app list: My settings, Accounts, Log out
// (sign out) and the web-search row. Only the app rows are replaced by the
// "Couldn't load apps" line with Retry, and the normal search hint is hidden.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import CommandLauncher from './CommandLauncher';
import { LauncherProvider } from './launcher';
import { loadPalette } from './paletteLoader';
import type { AppActions } from './actions';
import { useServicesContext } from '../services';

vi.mock('../services', () => ({ useServicesContext: vi.fn() }));

function appActions(): AppActions {
  return {
    role: 'admin',
    themePref: 'light',
    editMode: false,
    attentionAvailable: false,
    setTheme: vi.fn(async () => true),
    logout: vi.fn(),
    toggleArrange: vi.fn(),
    goToDashboard: vi.fn(),
    openMySettings: vi.fn(),
    refresh: vi.fn(async () => 'refreshed' as const),
    openAlerts: vi.fn(),
    openChangelog: vi.fn(),
    showAttention: vi.fn(),
    openLibrary: vi.fn(),
    openCustomApp: vi.fn(),
    openAdminSettings: vi.fn(),
    openAccounts: vi.fn(),
  };
}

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

const WEB = { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' };

function setup() {
  const ctx = appActions();
  render(
    <LauncherProvider>
      <CommandLauncher services={[]} role="admin" actions={ctx} webSearch={WEB} loadState="error" />
    </LauncherProvider>,
  );
  fireEvent.keyDown(document, { key: 'k', metaKey: true });
  return { ctx, input: screen.getByTestId('launcher-input') as HTMLInputElement };
}
const type = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });
const optionNames = () => screen.queryAllByRole('option').map((o) => o.getAttribute('aria-label') ?? o.textContent ?? '');

describe('#977 r5-1 — Ctrl-K during a failed first load keeps the actions and the web row', () => {
  it('"settings" lists My settings, and Enter opens it', async () => {
    const { ctx, input } = setup();
    type(input, 'settings');
    expect(optionNames().some((n) => n.includes('My settings'))).toBe(true);
    const i = optionNames().findIndex((n) => n.includes('My settings'));
    for (let k = 0; k < i; k++) fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(ctx.openMySettings).toHaveBeenCalledTimes(1));
  });

  it('"sign out" lists Log out, and Enter signs out', async () => {
    const { ctx, input } = setup();
    type(input, 'sign out');
    const i = optionNames().findIndex((n) => n.includes('Log out'));
    expect(i).toBeGreaterThanOrEqual(0);
    for (let k = 0; k < i; k++) fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(ctx.logout).toHaveBeenCalledTimes(1));
  });

  it('"accounts" lists Accounts', () => {
    const { input } = setup();
    type(input, 'accounts');
    expect(optionNames().some((n) => n.includes('Accounts'))).toBe(true);
  });

  it('a query matching no action shows the web row, no false "No apps … match", and the load error', () => {
    const { input } = setup();
    type(input, 'plex');
    const dialog = screen.getByRole('dialog');
    expect(optionNames().some((n) => n.includes('DuckDuckGo'))).toBe(true);
    expect(within(dialog).queryByTestId('launcher-no-results')).toBeNull();
    expect(dialog.textContent).not.toMatch(/No apps/);
    expect(screen.getByTestId('launcher-live').textContent).not.toMatch(/match/i);
    expect(within(dialog).getByTestId('launcher-load-error')).toHaveTextContent("Couldn't load apps");
    expect(within(dialog).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('the normal search hint is hidden', () => {
    const { input } = setup();
    expect(screen.queryByText(/Tip: > for actions/)).toBeNull();
    type(input, 'settings');
    expect(screen.queryByText(/Tip: > for actions/)).toBeNull();
  });
});
