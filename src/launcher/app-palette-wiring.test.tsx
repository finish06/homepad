import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../app/App';
import { authConfig, logout, me, refreshStatus, setThemePref, type User } from '../api';
import { loadPalette } from './paletteLoader';

// SPEC-command-palette-actions §5.2, AC-013 (plan TASK-008) — App hands the
// palette the same callbacks as the header's menus (appActions). Each case
// runs one action from Ctrl-K and asserts what the page shows after it.

vi.mock('../grid/AppGrid', () => ({
  default: (props: { editMode?: boolean }) => <div data-testid="app-grid-stub" data-edit={String(!!props.editMode)} />,
}));
vi.mock('../library/LibraryBrowse', () => ({ default: () => <div data-testid="library-stub" /> }));
vi.mock('../library/ServiceForm', () => ({ default: () => <div data-testid="form-stub" /> }));
vi.mock('../library/SettingsPanel', () => ({
  default: (props: { scope?: string; initialSection?: string }) => (
    <div data-testid="settings-panel-stub" data-scope={props.scope ?? ''} data-section={props.initialSection ?? ''} />
  ),
}));
vi.mock('../app/ChangelogOverlay', () => ({ default: () => <div data-testid="changelog-stub" /> }));
vi.mock('../alerts/AlertHistoryPanel', () => ({ default: () => <div data-testid="alerts-stub" /> }));

vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  authConfig: vi.fn(),
  systemConfig: vi.fn(() => Promise.resolve({ showUptimeDisplay: true, statusDegradedMs: 1000 })),
  me: vi.fn(),
  logout: vi.fn(() => Promise.resolve()),
  setThemePref: vi.fn(() => Promise.resolve(true)),
  refreshStatus: vi.fn(() => Promise.resolve({ ok: false, status: 503 })),
  categories: vi.fn(() => Promise.resolve([{ id: 'c1', name: 'Media', sortIndex: 0, gridWidth: 6 }])),
  servicesWithStatus: vi.fn(() =>
    Promise.resolve({
      status: 200,
      services: [
        {
          id: 'plex', slug: 'plex', name: 'Plex', description: '', url: 'https://plex.example.test', icon: '',
          status: 'UP', favorite: false, iconLight: false, iconDark: false, categoryId: 'c1', categoryName: 'Media',
        },
      ],
    }),
  ),
}));

const ADMIN: User = { id: 'a1', email: 'admin@example.test', role: 'admin', themePref: 'light' };
const KID: User = { id: 'k1', email: '', role: 'kid', themePref: 'light', name: 'Maya', displayName: 'Maya', avatarColor: 'teal' };

beforeAll(async () => {
  await loadPalette();
});
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(authConfig).mockResolvedValue({ oidcEnabled: false } as never);
});
afterEach(() => vi.clearAllMocks());

async function boot(who: User) {
  vi.mocked(me).mockResolvedValue(who as never);
  render(<App />);
  await screen.findByTestId('app-grid-stub');
}

// Ctrl-K until the palette is open. The grid stub can be on the page before
// LauncherProvider's effect has added its key listener (a passive effect runs
// after the commit that drew it); on a loaded runner a single key press could
// land first and be lost (#902 QA). A press while open does nothing, so
// pressing again is safe.
async function openPalette(): Promise<HTMLInputElement> {
  await waitFor(() => {
    if (!screen.queryByTestId('launcher-input')) fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(screen.getByTestId('launcher-input')).toBeInTheDocument();
  });
  return screen.getByTestId('launcher-input') as HTMLInputElement;
}

async function run(words: string) {
  const input = await openPalette();
  fireEvent.change(input, { target: { value: `>${words}` } });
  await screen.findByRole('option', { name: new RegExp(`^${words}`, 'i') });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(screen.queryByTestId('launcher-modal')).toBeNull());
}

describe('Ctrl-K runs what the menus run', () => {
  it('My settings opens the settings panel, personal scope', async () => {
    await boot(ADMIN);
    await run('My settings');
    const panel = await screen.findByTestId('settings-panel-stub');
    expect(panel).toHaveAttribute('data-scope', 'personal');
  });

  it('Admin settings opens it in the admin scope', async () => {
    await boot(ADMIN);
    await run('Admin settings');
    expect(await screen.findByTestId('settings-panel-stub')).toHaveAttribute('data-scope', 'admin');
  });

  it('Accounts opens it at Accounts', async () => {
    await boot(ADMIN);
    await run('Accounts');
    const panel = await screen.findByTestId('settings-panel-stub');
    expect(panel).toHaveAttribute('data-section', 'accounts');
  });

  it('Add apps opens the Library', async () => {
    await boot(ADMIN);
    await run('Add apps');
    expect(await screen.findByTestId('library-stub')).toBeInTheDocument();
  });

  it('Add custom app opens the form', async () => {
    await boot(ADMIN);
    await run('Add custom app');
    expect(await screen.findByTestId('form-stub')).toBeInTheDocument();
  });

  it("What's new and Alert history", async () => {
    await boot(ADMIN);
    await run("What's new");
    expect(await screen.findByTestId('changelog-stub')).toBeInTheDocument();
    await run('Alert history');
    expect(await screen.findByTestId('alerts-stub')).toBeInTheDocument();
  });

  it('Arrange apps turns arranging on and hands focus to its controls; then the row reads "Done arranging"', async () => {
    await boot(ADMIN);
    await run('Arrange apps');
    await waitFor(() => expect(screen.getByTestId('app-grid-stub')).toHaveAttribute('data-edit', 'true'));
    // D-11 — focus goes to what the action opened: the toolbar's Done, as
    // from the Gear (#831).
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('exit-edit-mode')));
    await run('Done arranging');
    await waitFor(() => expect(screen.getByTestId('app-grid-stub')).toHaveAttribute('data-edit', 'false'));
    // SPEC-edit-mode-controls AC-020 (review of #915) — the palette gave focus
    // back to Done, which left with the toolbar: it goes to the Gear, never <body>.
    await waitFor(() => expect(screen.getByTestId('settings-gear')).toHaveFocus());
  });

  it('Go to my dashboard scrolls to the top', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await boot(ADMIN);
    await run('Go to my dashboard');
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' }));
  });

  it('Theme: Dark saves the theme', async () => {
    await boot(ADMIN);
    await run('Theme: Dark');
    await waitFor(() => expect(setThemePref).toHaveBeenCalledWith('dark'));
  });

  it('Refresh status asks the server and says what came of it', async () => {
    await boot(ADMIN);
    await run('Refresh status');
    await waitFor(() => expect(refreshStatus).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('launcher-announce')).not.toBeEmptyDOMElement());
  });

  it('Log out signs out', async () => {
    await boot(ADMIN);
    await run('Log out');
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  });

  it('a kid gets the kid menu’s four actions (the 403 recorder is in the browser gate)', async () => {
    await boot(KID);
    const input = await openPalette();
    expect(input).toHaveAttribute('placeholder', 'Search your apps');
    fireEvent.change(input, { target: { value: '>' } });
    await screen.findByRole('option', { name: 'Log out' });
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('aria-label'))).toEqual([
      'Theme: System',
      'Theme: Light, Current',
      'Theme: Dark',
      'Log out',
    ]);
  });
});
