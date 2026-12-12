import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppHeader from './AppHeader';
import { LauncherProvider } from '../launcher/launcher';
import type { User } from '../api';

// SPEC-density-to-my-settings §4 (AC-007..AC-011) — the gear's "Edit dashboard"
// becomes "Arrange apps" and moves under "Add apps".
//
// OQ-3 resolved by Caleb 2026-09-23: the admin/personal section boundary does
// NOT hold here. "Arrange apps" sat directly under "Add apps" in the My
// Dashboard section, grouped by the task rather than by permission.
// SPEC-header-menus-clarity reverses the order and the naming: Arrange apps is
// first, Add apps sits under "Administration", and the pencil and its menu are
// named "Edit dashboard" (the cases marked superseded below).

const user = (role: 'admin' | 'member'): User =>
  ({ id: 'u1', email: 'a@b.test', role, themePref: 'system' }) as User;

function renderHeader(role: 'admin' | 'member' = 'admin') {
  return render(
    <LauncherProvider>
    <AppHeader
      user={user(role)}
      editMode={false}
      onToggleEdit={vi.fn()}
      onOpenLibrary={vi.fn()}
      onOpenCustomAppForm={vi.fn()}
      onOpenAdminSettings={vi.fn()}
      onOpenMySettings={vi.fn()}
      onLogout={vi.fn()}
      alertCount={0}
      onAlertClick={vi.fn()}
    />
    </LauncherProvider>,
  );
}

const openGear = async () => {
  await userEvent.click((await screen.findByTestId('settings-gear')));
  await screen.findByTestId('gear-menu');
  return screen.getByTestId('gear-menu');
};

afterEach(() => vi.clearAllMocks());

describe('gear menu — "Arrange apps" (AC-007..AC-011)', () => {
  it('AC-007 — the item reads "Arrange apps", and nothing says "Edit dashboard"', async () => {
    renderHeader('admin');
    const menu = await openGear();
    expect(within(menu).getByTestId('gear-edit-dashboard')).toHaveTextContent('Arrange apps');
    expect(menu.textContent).not.toMatch(/Edit dashboard/i);
  });

  // SUPERSEDED by SPEC-header-menus-clarity D-2/D-3 (AC-003). It asserted
  // Arrange apps sat directly under Add apps (OQ-3). Now Arrange apps is first
  // for everyone, and Add apps sits under the admin's Administration shield,
  // because it changes the catalog everyone shares. Kept as a live test of the
  // new order so the reversal shows in this file's history.
  it('AC-007 / OQ-3 (superseded by SPEC-header-menus-clarity AC-003) — Arrange apps comes first, Add apps follows', async () => {
    renderHeader('admin');
    const menu = await openGear();
    const items = Array.from(menu.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')).map(
      (el) => el.getAttribute('data-testid'),
    );
    expect(items).toEqual(['gear-edit-dashboard', 'gear-add-apps', 'gear-add-custom-app']);
  });

  it('AC-008 — behaviour is unchanged: checkbox role, aria-checked, admin-only', async () => {
    renderHeader('admin');
    const menu = await openGear();
    const item = within(menu).getByTestId('gear-edit-dashboard');
    expect(item).toHaveAttribute('role', 'menuitemcheckbox');
    expect(item).toHaveAttribute('aria-checked', 'false');
  });

  it('AC-008 — clicking it still toggles edit mode', async () => {
    const onToggleEdit = vi.fn();
    render(
      <LauncherProvider>
      <AppHeader
        user={user('admin')}
        editMode={false}
        onToggleEdit={onToggleEdit}
        onOpenLibrary={vi.fn()}
        onOpenCustomAppForm={vi.fn()}
        onOpenAdminSettings={vi.fn()}
        onOpenMySettings={vi.fn()}
        onLogout={vi.fn()}
        alertCount={0}
        onAlertClick={vi.fn()}
      />
      </LauncherProvider>,
    );
    await userEvent.click((await screen.findByTestId('settings-gear')));
    await screen.findByTestId('gear-menu');
    await userEvent.click(screen.getByTestId('gear-edit-dashboard'));
    expect(onToggleEdit).toHaveBeenCalled();
  });

  // SUPERSEDED by SPEC-header-menus-clarity D-1 (AC-001/AC-002). It asserted
  // neither the trigger nor the menu was named "Edit dashboard", because that
  // was the old name of the item now called "Arrange apps". The pencil and its
  // menu are named "Edit dashboard" now: the name says what the menu does. The
  // item keeps "Arrange apps" (AC-007 above).
  it('AC-009 (superseded by SPEC-header-menus-clarity AC-001/AC-002) — the trigger and the menu are named "Edit dashboard"; the item is not', async () => {
    renderHeader('admin');
    const trigger = (await screen.findByTestId('settings-gear'));
    expect(trigger).toHaveAttribute('aria-label', 'Edit dashboard');
    const menu = await openGear();
    expect(menu).toHaveAttribute('aria-label', 'Edit dashboard');
    expect(within(menu).getByTestId('gear-edit-dashboard')).not.toHaveTextContent(/Edit dashboard/i);
  });

  it('AC-010 — Add apps and Add custom app keep their labels and testids', async () => {
    renderHeader('admin');
    const menu = await openGear();
    expect(within(menu).getByTestId('gear-add-apps')).toHaveTextContent('Add apps');
    expect(within(menu).getByTestId('gear-add-custom-app')).toHaveTextContent('Add custom app');
  });

  it('AC-013 — the testid is retained despite the label change', async () => {
    renderHeader('admin');
    const menu = await openGear();
    expect(within(menu).queryByTestId('gear-edit-dashboard')).not.toBeNull();
  });

  // TC-006 is SUPERSEDED by SPEC-v29-favorite-star-arrange-only AC-005. The
  // original asserted a non-admin sees no Arrange apps item; v29 deliberately
  // reverses it (see the spec's "Supersedes" header). Kept as a live test of the
  // NEW rule rather than deleted, so the reversal is visible in this file's
  // history instead of looking like coverage that quietly disappeared.
  //
  // SPEC-ui-quick-wins AC-017 reverses the other half: it asserted a non-admin
  // sees BOTH Add apps and Arrange apps. Adding from the Library is admin-only
  // on the server since 18.0.0, so a member now sees Arrange apps and NOT Add
  // apps (that spec supersedes v18-gear-edit-menu A2 and D4 for members only).
  it('TC-006 (v29 AC-005, SPEC-ui-quick-wins AC-017) — a non-admin sees Arrange apps and not Add apps', async () => {
    renderHeader('member');
    const menu = await openGear();
    expect(within(menu).queryByTestId('gear-add-apps')).toBeNull();
    expect(within(menu).queryByTestId('gear-edit-dashboard')).not.toBeNull();
  });

  it('v29 AC-006 — the non-admin arrange item exposes no admin-only siblings', async () => {
    // Opening the mode to everyone must not open the ADMIN section with it. This
    // is the half of the reversal that could go wrong silently.
    renderHeader('member');
    const menu = await openGear();
    expect(within(menu).queryByTestId('gear-menu-section-admin')).toBeNull();
    expect(within(menu).queryByTestId('gear-add-custom-app')).toBeNull();
  });
});
