import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import AppHeader from './AppHeader';
import { LauncherProvider } from '../launcher/launcher';
import { ThemeProvider } from '../theme/theme';
import type { User } from '../api';

expect.extend(toHaveNoViolations);

// The open menus portal into document.body, outside the render container, so
// axe scans the body with every rule on but one: `region` (page content inside
// landmarks) is a page-level check. Here the header renders without the app's
// <main>, and a popup portalled to <body> sits outside any landmark by design.
const AXE_BODY = { rules: { region: { enabled: false } } };

// SPEC-header-menus-clarity — one meaning per header icon. The pencil (it was
// the gear; test ids keep `settings-gear` / `gear-*`, D-7) edits the page; the
// avatar holds you and the household. AC-007 / AC-008 (the avatar menu) are in
// UserMenu.test.tsx; AC-010 (Ctrl-K) in launcher/actions.test.tsx and
// app-palette-wiring.test.tsx; AC-012 and TC-005 in the browser gate.

const ADMIN: User = { id: 'a1', email: 'admin@example.test', role: 'admin', themePref: 'light' };
const MEMBER: User = { id: 'm1', email: 'member@example.test', role: 'member', themePref: 'light' };
const KID: User = {
  id: 'k1',
  email: '',
  role: 'kid',
  themePref: 'light',
  name: 'Maya',
  displayName: 'Maya',
  avatarColor: 'teal',
};

const NOTE =
  'These tiles and categories are the shared homelab catalog, managed by your admin. Favorite the ones you use most and arrange them on your home screen.';

function renderHeader(user: User, props: Partial<React.ComponentProps<typeof AppHeader>> = {}) {
  return render(
    <ThemeProvider userPref="light">
      <LauncherProvider>
        <AppHeader
          user={user}
          onOpenLibrary={() => {}}
          onOpenCustomAppForm={() => {}}
          onOpenAdminSettings={() => {}}
          onOpenMySettings={() => {}}
          onOpenAccounts={() => {}}
          onLogout={() => {}}
          alertCount={0}
          onAlertClick={() => {}}
          {...props}
        />
      </LauncherProvider>
    </ThemeProvider>,
  );
}

async function openEditMenu(u: ReturnType<typeof userEvent.setup>) {
  await u.click(await screen.findByTestId('settings-gear'));
  return screen.findByTestId('gear-menu');
}

// Items and labels of the open edit menu, in order: menuitems by test id, the
// section label as "Administration", the separator as "—", the note as "note".
function editMenuShape(menu: HTMLElement) {
  const out: string[] = [];
  menu.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="separator"], [data-testid]').forEach((el) => {
    const id = el.getAttribute('data-testid');
    const role = el.getAttribute('role');
    if (role === 'separator') out.push('—');
    else if (id === 'gear-menu-section-admin') out.push('Administration');
    else if (id === 'gear-menu-note') out.push('note');
    else if (id?.startsWith('gear-') && (role === 'menuitem' || role === 'menuitemcheckbox')) out.push(id);
  });
  return out;
}

afterEach(() => vi.clearAllMocks());

// Kept first in the file: React.lazy caches the loaded menu, so only the first
// render of the file shows the placeholder.
describe('AC-001 — the pencil trigger', () => {
  it('the loading placeholder shows the same pencil and the same name', async () => {
    renderHeader(ADMIN);
    const slot = screen.getByRole('button', { name: 'Edit dashboard' });
    expect(slot).toHaveAttribute('aria-disabled');
    expect(slot.querySelector('svg.lucide-pencil')).not.toBeNull();
    // Then the real trigger lands in its place.
    await screen.findByTestId('settings-gear');
  });

  it('the trigger shows a pencil SVG, not the gear, and is named "Edit dashboard"', async () => {
    renderHeader(ADMIN);
    const trigger = await screen.findByTestId('settings-gear');
    expect(trigger).toHaveAccessibleName('Edit dashboard');
    const svg = trigger.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg).toHaveClass('lucide-pencil');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    // The gear's cog was a circle plus a long toothed path; the pencil has neither.
    expect(trigger.querySelector('circle')).toBeNull();
    // No text glyph stands in for the icon (SPEC-edit-mode-controls AC-034).
    expect(trigger.textContent).toBe('');
  });
});

describe('AC-002 — the edit menu', () => {
  it('is named "Edit dashboard" and has no "My Dashboard" label', async () => {
    const u = userEvent.setup();
    renderHeader(ADMIN);
    const menu = await openEditMenu(u);
    expect(menu).toHaveAccessibleName('Edit dashboard');
    expect(menu).not.toHaveTextContent(/my dashboard/i);
    expect(within(menu).queryByTestId('gear-menu-section-personal')).toBeNull();
  });
});

describe('AC-003 — admin edit menu', () => {
  it('Arrange apps; separator; shield "Administration"; Add apps; Add custom app', async () => {
    const u = userEvent.setup();
    renderHeader(ADMIN);
    const menu = await openEditMenu(u);
    expect(editMenuShape(menu)).toEqual([
      'gear-edit-dashboard',
      '—',
      'Administration',
      'gear-add-apps',
      'gear-add-custom-app',
    ]);
    const label = within(menu).getByTestId('gear-menu-section-admin');
    expect(label).toHaveTextContent(/^Administration$/);
    expect(label).toHaveClass('text-warning-text');
    expect(label.querySelector('svg')).not.toBeNull(); // the shield
    expect(menu).not.toHaveTextContent(/admin editing/i);
    // The note is a member's; an admin manages the catalog.
    expect(within(menu).queryByTestId('gear-menu-note')).toBeNull();
    expect(within(menu).getByTestId('gear-edit-dashboard')).not.toHaveAttribute('aria-describedby');
  });
});

describe('AC-004 — member edit menu', () => {
  it('Arrange apps, then the shared-catalog note; no Administration, no Add items', async () => {
    const u = userEvent.setup();
    renderHeader(MEMBER);
    const menu = await openEditMenu(u);
    expect(editMenuShape(menu)).toEqual(['gear-edit-dashboard', 'note']);
    expect(within(menu).getByTestId('gear-menu-note')).toHaveTextContent(NOTE);
    expect(within(menu).getByTestId('gear-menu-note')).not.toHaveTextContent(/personal dashboard/i);
    // The note is text, not an item, so the arrows never reach it: Arrange
    // apps carries it as its description, and a screen reader reads both.
    const note = within(menu).getByTestId('gear-menu-note');
    const arrange = within(menu).getByTestId('gear-edit-dashboard');
    expect(note.id).toBeTruthy();
    expect(arrange).toHaveAttribute('aria-describedby', note.id);
    expect(arrange).toHaveAccessibleDescription(NOTE);
    expect(within(menu).queryByTestId('gear-menu-section-admin')).toBeNull();
    expect(within(menu).queryByTestId('gear-add-apps')).toBeNull();
    expect(within(menu).queryByTestId('gear-add-custom-app')).toBeNull();
  });
});

describe('AC-005 — every edit-menu action does what it did', () => {
  it('Arrange apps toggles arranging and reflects its state', async () => {
    const u = userEvent.setup();
    const onToggleEdit = vi.fn();
    const { rerender } = renderHeader(ADMIN, { onToggleEdit });
    let menu = await openEditMenu(u);
    expect(within(menu).getByTestId('gear-edit-dashboard')).toHaveAttribute('aria-checked', 'false');
    await u.click(within(menu).getByTestId('gear-edit-dashboard'));
    expect(onToggleEdit).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('gear-menu')).toBeNull());

    rerender(
      <ThemeProvider userPref="light">
        <LauncherProvider>
          <AppHeader
            user={ADMIN}
            editMode
            onToggleEdit={onToggleEdit}
            onOpenAdminSettings={() => {}}
            onOpenMySettings={() => {}}
            onLogout={() => {}}
            alertCount={0}
            onAlertClick={() => {}}
          />
        </LauncherProvider>
      </ThemeProvider>,
    );
    menu = await openEditMenu(u);
    expect(within(menu).getByTestId('gear-edit-dashboard')).toHaveAttribute('aria-checked', 'true');
  });

  it('Add apps opens the Library and Add custom app opens the form', async () => {
    const u = userEvent.setup();
    const onOpenLibrary = vi.fn();
    const onOpenCustomAppForm = vi.fn();
    renderHeader(ADMIN, { onOpenLibrary, onOpenCustomAppForm });
    await u.click(within(await openEditMenu(u)).getByTestId('gear-add-apps'));
    expect(onOpenLibrary).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('gear-menu')).toBeNull());
    await u.click(within(await openEditMenu(u)).getByTestId('gear-add-custom-app'));
    expect(onOpenCustomAppForm).toHaveBeenCalledTimes(1);
  });
});

describe('AC-006 — the pencil is recoloured while arranging', () => {
  it('carries data-active and the whole-control fill only in arrange mode', async () => {
    const { unmount } = renderHeader(ADMIN, { editMode: true });
    const on = await screen.findByTestId('settings-gear');
    expect(on).toHaveAttribute('data-active', 'true');
    expect(on.className).toMatch(/data-active:bg-primary/);
    expect(on.className).toMatch(/data-active:text-primary-foreground/);
    unmount();
    renderHeader(ADMIN, { editMode: false });
    expect(await screen.findByTestId('settings-gear')).not.toHaveAttribute('data-active');
  });
});

describe('AC-009 — kids', () => {
  it('a kid has no edit trigger and no placeholder for one', async () => {
    renderHeader(KID);
    await screen.findByTestId('user-menu-trigger');
    expect(screen.queryByTestId('settings-gear')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit dashboard' })).toBeNull();
  });
});

describe('AC-011 — keys and axe on both open menus', () => {
  for (const [role, user] of [
    ['admin', ADMIN],
    ['member', MEMBER],
  ] as const) {
    // The menus render through a portal into document.body, outside the
    // render container, so axe scans the body, with every rule on
    // (aria-required-children included: a menu owns only menu roles/groups).
    it(`${role}: the open edit menu has no axe violations`, async () => {
      const u = userEvent.setup();
      const { container } = renderHeader(user);
      const menu = await openEditMenu(u);
      expect(container.contains(menu)).toBe(false);
      const results = await axe(document.body, AXE_BODY);
      expect(results).toHaveNoViolations();
    });

    it(`${role}: the open avatar menu has no axe violations`, async () => {
      const u = userEvent.setup();
      const { container } = renderHeader(user);
      await u.click(await screen.findByTestId('user-menu-trigger'));
      const menu = await screen.findByTestId('user-menu');
      expect(container.contains(menu)).toBe(false);
      const results = await axe(document.body, AXE_BODY);
      expect(results).toHaveNoViolations();
    });
  }

  // A role=menu owns only menu items, groups and separators. axe 4.10 lets a
  // bare <p> straight inside the menu pass, so this checks the structure
  // itself: the member's note sits inside the Arrange apps group (#952 review).
  for (const [role, user] of [
    ['admin', ADMIN],
    ['member', MEMBER],
  ] as const) {
    it(`${role}: every child of the edit menu has a menu role`, async () => {
      const u = userEvent.setup();
      renderHeader(user);
      const menu = await openEditMenu(u);
      const roles = Array.from(menu.children).map((el) => el.getAttribute('role'));
      expect(roles.length).toBeGreaterThan(0);
      for (const r of roles) expect(['group', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'separator']).toContain(r);
    });
  }

  it('member: Escape closes the edit menu and returns focus to the pencil', async () => {
    const u = userEvent.setup();
    renderHeader(MEMBER);
    const trigger = await screen.findByTestId('settings-gear');
    trigger.focus();
    await u.keyboard('{Enter}');
    const menu = await screen.findByTestId('gear-menu');
    await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
    // The note is text, not an item: the arrows never land on it.
    await u.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(within(menu).getByTestId('gear-edit-dashboard'));
    await u.keyboard('{Escape}');
    expect(screen.queryByTestId('gear-menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });
});
