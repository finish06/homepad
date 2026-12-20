import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppHeader from './AppHeader';
import { LauncherProvider } from '../launcher/launcher';
import type { User } from '../api';

// The account menu's chunk fails to load: its slot offers reload and Sign out.
// An adult's Sign out is an icon button on a phone (named "Sign out", the word
// from 640 up), so the row fits at 320 beside the pencil and the bell (#952
// review; tests/browser-gate/header-menus-clarity.spec.ts measures it). A
// kid's keeps the word at every width (SPEC-kid-accounts K-2).
// The lazy menu renders a component that throws what a failed dynamic import
// throws, which ChunkErrorBoundary takes for a chunk that didn't load.
vi.mock('./UserMenu', () => ({
  default: () => {
    throw new TypeError('Failed to fetch dynamically imported module: /assets/UserMenu-x.js');
  },
}));

const ADMIN: User = { id: 'a1', email: 'admin@example.test', role: 'admin', themePref: 'light' };
const KID: User = { id: 'k1', email: '', role: 'kid', themePref: 'light', name: 'Maya', displayName: 'Maya', avatarColor: 'teal' };

function renderHeader(user: User, onLogout = vi.fn()) {
  render(
    <LauncherProvider>
      <AppHeader user={user} onOpenAdminSettings={() => {}} onOpenMySettings={() => {}} onLogout={onLogout} alertCount={0} onAlertClick={() => {}} />
    </LauncherProvider>,
  );
  return onLogout;
}

describe('the account menu failed to load', () => {
  it('adult: Sign out is named "Sign out", an icon below 640 and the word from 640 up, and signs out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onLogout = renderHeader(ADMIN);
    const failed = await screen.findByTestId('menu-load-failed');
    const signOut = within(failed).getByRole('button', { name: 'Sign out' });
    expect(signOut).toHaveClass('size-11', 'sm:w-auto');
    expect(signOut.querySelector('.sm\\:hidden svg')).not.toBeNull();
    expect(within(signOut).getByText('Sign out')).toHaveClass('hidden', 'sm:inline');
    await userEvent.click(signOut);
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('kid: Sign out keeps its word at every width', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderHeader(KID);
    const failed = await screen.findByTestId('menu-load-failed');
    const signOut = within(failed).getByRole('button', { name: 'Sign out' });
    expect(signOut).toHaveTextContent('Sign out');
    expect(signOut.querySelector('svg')).toBeNull();
    expect(signOut).not.toHaveClass('size-11');
    // Named by its own word: no aria-label or tooltip repeating it (#955).
    expect(signOut).not.toHaveAttribute('aria-label');
    expect(signOut).not.toHaveAttribute('title');
    expect(within(failed).getAllByRole('button', { name: 'Sign out' })).toHaveLength(1);
  });
});
