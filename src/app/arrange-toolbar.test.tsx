import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import App from './App';
import { authConfig, me, type User } from '../api';

// SPEC-edit-mode-controls §4.3, §4.5 — the sticky arrange toolbar in App.
// AppGrid is stubbed: it shows its Add box dialog while App says so
// (`addBoxOpen`) and closes it through `onAddBoxClose`, as the real grid does
// (box-menu.test.tsx and AppGrid.test.tsx cover the dialog itself). Sticking
// under the top bar, one line and scroll padding are browser-gate checks
// (tests/browser-gate/edit-mode-controls.spec.ts).

vi.mock('../grid/AppGrid', () => ({
  default: function AppGridStub(props: { addBoxOpen?: boolean; onAddBoxClose?: () => void; editMode?: boolean }) {
    return (
      <div data-testid="app-grid-stub" data-edit={String(!!props.editMode)}>
        <h2 data-testid="box-title" tabIndex={-1}>
          Media
        </h2>
        {props.addBoxOpen && (
          <div role="dialog" aria-label="Add box" data-testid="add-box-modal">
            <button type="button" data-testid="add-box-cancel" onClick={props.onAddBoxClose}>
              Cancel
            </button>
          </div>
        )}
      </div>
    );
  },
}));

vi.mock('../library/LibraryBrowse', () => ({
  default: (props: { onClose: () => void }) => (
    <div data-testid="library-stub">
      <button data-testid="lib-close" onClick={props.onClose}>
        close
      </button>
    </div>
  ),
}));

vi.mock('../api', () => ({
  authConfig: vi.fn(),
  systemConfig: vi.fn(() => Promise.resolve({ showUptimeDisplay: true })),
  me: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  setThemePref: vi.fn(),
  categories: vi.fn(() => Promise.resolve([])),
  services: vi.fn(() => Promise.resolve([])),
  servicesWithStatus: vi.fn(() => Promise.resolve({ status: 200, services: [] })),
}));

expect.extend(toHaveNoViolations);

const MEMBER: User = { id: 'u1', email: 'nani@ohana.io', role: 'member', themePref: 'system' };
const ADMIN: User = { id: 'a1', email: 'lilo@ohana.io', role: 'admin', themePref: 'system' };

beforeEach(() => {
  vi.mocked(authConfig).mockResolvedValue({ oidcEnabled: false } as never);
});
afterEach(() => vi.clearAllMocks());

async function boot(who: User) {
  vi.mocked(me).mockResolvedValue(who as never);
  render(<App />);
  await screen.findByTestId('app-grid-stub');
}

type U = ReturnType<typeof userEvent.setup>;
async function arrangeFromGear(u: U) {
  await u.click(await screen.findByTestId('settings-gear'));
  await screen.findByTestId('gear-menu');
  await u.click(screen.getByTestId('gear-edit-dashboard'));
  return screen.findByRole('toolbar', { name: 'Arrange mode' });
}

describe('the arrange toolbar — admin (AC-017 – AC-021, AC-025)', () => {
  it('AC-017 — not shown outside arranging', async () => {
    await boot(ADMIN);
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.queryByTestId('arrange-toolbar')).toBeNull();
  });

  it('AC-017, AC-018 — the label, Add apps, Add box and Done; the banner is gone', async () => {
    const u = userEvent.setup();
    await boot(ADMIN);
    const bar = await arrangeFromGear(u);
    expect(bar).toHaveAttribute('data-testid', 'arrange-toolbar');
    // The label says the changes are for everyone: the full words from 640px
    // up, the short ones below (UX §3); only one shows at a time (CSS).
    const label = within(bar).getByTestId('arrange-toolbar-label');
    expect(within(label).getByText('Editing for everyone')).toHaveClass('max-sm:hidden');
    expect(within(label).getByText('For everyone')).toHaveClass('sm:hidden');
    expect(within(bar).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Add apps',
      'Add box',
      'Done',
    ]);
    expect(within(bar).getByTestId('exit-edit-mode')).toHaveTextContent('Done');
    expect(screen.queryByTestId('edit-mode-banner')).toBeNull();
    expect(screen.queryByText(/Editing the shared catalog/)).toBeNull();
  });

  it('AC-022 — below 640px the buttons read “+ Apps” and “+ Box”; their names stay', async () => {
    const u = userEvent.setup();
    await boot(ADMIN);
    const bar = await arrangeFromGear(u);
    const apps = within(bar).getByRole('button', { name: 'Add apps' });
    const box = within(bar).getByRole('button', { name: 'Add box' });
    expect(within(apps).getByText('Apps')).toHaveClass('sm:hidden');
    expect(within(apps).getByText('Add apps')).toHaveClass('max-sm:hidden');
    expect(within(box).getByText('Box')).toHaveClass('sm:hidden');
    expect(within(box).getByText('Add box')).toHaveClass('max-sm:hidden');
    // The + is an icon, never text.
    expect(apps.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(apps.textContent).not.toContain('+');
  });

  it('AC-018 — the label is plain text, not a live region', async () => {
    const u = userEvent.setup();
    await boot(ADMIN);
    const bar = await arrangeFromGear(u);
    expect(bar.querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull();
    expect(bar).not.toHaveAttribute('aria-live');
  });

  it('AC-025 — arranging from the Gear puts focus on Done', async () => {
    const u = userEvent.setup();
    await boot(ADMIN);
    await arrangeFromGear(u);
    await waitFor(() => expect(screen.getByTestId('exit-edit-mode')).toHaveFocus());
  });

  it('AC-020 — Done leaves arranging and puts focus on the Gear', async () => {
    const u = userEvent.setup();
    await boot(ADMIN);
    await arrangeFromGear(u);
    await u.click(screen.getByTestId('exit-edit-mode'));
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.getByTestId('app-grid-stub')).toHaveAttribute('data-edit', 'false');
    await waitFor(() => expect(screen.getByTestId('settings-gear')).toHaveFocus());
  });

  it('AC-021 — Add box opens the grid’s dialog; closing it returns focus to Add box', async () => {
    const u = userEvent.setup();
    await boot(ADMIN);
    const bar = await arrangeFromGear(u);
    const add = within(bar).getByRole('button', { name: 'Add box' });
    await u.click(add);
    expect(await screen.findByTestId('add-box-modal')).toBeInTheDocument();
    await u.click(screen.getByTestId('add-box-cancel'));
    expect(screen.queryByTestId('add-box-modal')).toBeNull();
    await waitFor(() => expect(add).toHaveFocus());
  });

  it('AC-021 — Add apps opens the App Library; closing it returns focus to Add apps', async () => {
    const u = userEvent.setup();
    await boot(ADMIN);
    const bar = await arrangeFromGear(u);
    const add = within(bar).getByRole('button', { name: 'Add apps' });
    await u.click(add);
    expect(await screen.findByTestId('library-stub')).toBeInTheDocument();
    await u.click(screen.getByTestId('lib-close'));
    expect(screen.queryByTestId('library-stub')).toBeNull();
    await waitFor(() => expect(add).toHaveFocus());
  });

  it('AC-018 — Left and Right move between the toolbar’s buttons; Home and End jump', async () => {
    const u = userEvent.setup();
    await boot(ADMIN);
    const bar = await arrangeFromGear(u);
    const [apps, box, done] = within(bar).getAllByRole('button');
    await waitFor(() => expect(done).toHaveFocus());
    await u.keyboard('{ArrowLeft}');
    expect(box).toHaveFocus();
    await u.keyboard('{ArrowLeft}');
    expect(apps).toHaveFocus();
    await u.keyboard('{ArrowLeft}');
    expect(done).toHaveFocus();
    await u.keyboard('{ArrowRight}');
    expect(apps).toHaveFocus();
    await u.keyboard('{End}');
    expect(done).toHaveFocus();
    await u.keyboard('{Home}');
    expect(apps).toHaveFocus();
  });

  it('axe: the toolbar has no violations', async () => {
    const u = userEvent.setup();
    await boot(ADMIN);
    const bar = await arrangeFromGear(u);
    expect(await axe(bar)).toHaveNoViolations();
  });
});

describe('the arrange toolbar — member (AC-036, Q2 = A)', () => {
  it('a member gets “Picking favorites” and Done only', async () => {
    const u = userEvent.setup();
    await boot(MEMBER);
    const bar = await arrangeFromGear(u);
    expect(within(bar).getByTestId('arrange-toolbar-label')).toHaveTextContent('Picking favorites');
    expect(bar.textContent).not.toMatch(/everyone/i);
    expect(within(bar).getAllByRole('button').map((b) => b.textContent)).toEqual(['Done']);
    expect(within(bar).queryByRole('button', { name: 'Add apps' })).toBeNull();
    expect(within(bar).queryByRole('button', { name: 'Add box' })).toBeNull();
  });

  it('arranging from the Gear focuses the member’s Done; Done returns to the Gear', async () => {
    const u = userEvent.setup();
    await boot(MEMBER);
    await arrangeFromGear(u);
    await waitFor(() => expect(screen.getByTestId('exit-edit-mode')).toHaveFocus());
    await u.click(screen.getByTestId('exit-edit-mode'));
    expect(screen.queryByRole('toolbar')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('settings-gear')).toHaveFocus());
  });
});
