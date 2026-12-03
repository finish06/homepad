import type { User } from '../api';
import ThemeControl from '../theme/ThemeControl';
import { userInitials } from '../lib/initials';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, IdentityDot } from '@/components/local/avatar';
import { GridIcon, LibraryIcon, LogoutIcon, PeopleIcon, ShieldIcon, SlidersIcon } from './menuIcons';
import { KidTriggerFace, kidDisplayName } from './KidTriggerFace';
import { HeaderMenuContent } from '@/components/local/header-menu-content';
import { useMenuCloseFocus } from '@/components/local/menu-focus';

// v7 §6 — the single account affordance that replaces the old six-control bar.
// The avatar trigger opens a dropdown carrying identity, role, the theme
// control, My Dashboard, the admin-only Administration items and Log out.
//
// SPEC-design-system-v2-migration R3 — the registry `dropdown-menu` (Base UI
// Menu): role=menu / menuitem, the trigger's aria-haspopup / aria-expanded,
// Escape closes and returns focus to the trigger, Up/Down / Home / End walk
// every item (the theme segment's menuitemradio items too, DS AC-SG09), and
// an outside click closes it. One shape per control (spec §3.1): the scope
// words ("personal", "global") are text at the end of their item, not pills
// inside it; the account button is one round control the avatar fills.
export default function UserMenu({
  user,
  onOpenAdminSettings,
  onOpenMySettings,
  onGoToDashboard,
  onLogout,
  onOpenAccounts,
}: {
  user: User;
  onOpenAdminSettings: () => void;
  // SPEC-kid-accounts UX §1 — Administration → "Accounts" opens the Admin Panel
  // scrolled to its Accounts section. Optional: the item renders only when given.
  onOpenAccounts?: () => void;
  // SPEC-health-bar-visibility-toggle OQ-1 (a) — opens SettingsPanel in personal
  // scope. Offered to EVERY role: it carries only the user's own preferences.
  onOpenMySettings: () => void;
  onGoToDashboard?: () => void;
  onLogout: () => void;
}) {
  const isAdmin = user.role === 'admin';
  // SPEC-kid-accounts UX §5 / K-2 — a kid's menu is its name and color dot,
  // Appearance and a visible Sign out. Gated on the role, not on missing data.
  const isKid = user.role === 'kid';
  const kidName = kidDisplayName(user);
  const closeFocus = useMenuCloseFocus();

  return (
    <DropdownMenu modal={false} loopFocus onOpenChange={closeFocus.onOpenChange}>
      <DropdownMenuTrigger
        data-testid="user-menu-trigger"
        aria-label="Account menu"
        title={isKid ? kidName : user.email}
        render={
          isKid ? (
            // UX §5 — "◉ Maya ▾": the child recognises their own dashboard by it.
            <Button variant="ghost" className="kid-menu-trigger h-11 rounded-full px-3" />
          ) : (
            // #182 — the button is the >=44px hit area; the avatar inside is
            // decorative (DS AC-AV05), the button's name says what it opens.
            <Button variant="ghost" size="icon" className="size-11 rounded-full p-0" />
          )
        }
      >
        {isKid ? (
          <KidTriggerFace user={user} testId="kid-dot" />
        ) : (
          <Avatar initials={userInitials(user)} color={user.avatarColor} size={32} decorative />
        )}
      </DropdownMenuTrigger>

      <HeaderMenuContent finalFocus={closeFocus.finalFocus} data-testid="user-menu" aria-label="Account" className="w-64">
        {isKid ? (
          <>
            {/* K-2 — the kid's name and color dot. No role pill and no email:
                "kid" is a word for the admin, not for the child. */}
            <div className="flex items-center gap-2 px-2 py-2">
              <IdentityDot color={user.avatarColor} testId="kid-menu-dot" />
              <span data-testid="user-menu-name" className="truncate text-sm font-medium">
                {kidName}
              </span>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Appearance</DropdownMenuLabel>
              <div className="px-1 pb-1">
                <ThemeControl />
              </div>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {/* K-2 — visible, not hidden behind a long-press: it is how an
                admin gets this device back (UX §4), and leaving the dashboard
                is no threat under D4. */}
            <DropdownMenuItem data-testid="menu-logout" variant="destructive" onClick={onLogout}>
              <LogoutIcon />
              Sign out
            </DropdownMenuItem>
          </>
        ) : (
          <>
            {/* 1. Identity header */}
            <div className="flex flex-col items-start gap-1 px-2 py-2">
              <div data-testid="user-menu-email" className="max-w-full truncate text-sm font-medium">
                {user.email}
              </div>
              <Badge data-testid="user-menu-role" variant="secondary">
                {user.role}
              </Badge>
            </div>

            <DropdownMenuSeparator />

            {/* 3. Appearance — the theme control (SPEC-design-system-v2-migration
                §4.5: no accent picker; homepad is indigo for everyone). */}
            <DropdownMenuGroup>
              <DropdownMenuLabel>Appearance</DropdownMenuLabel>
              <div className="px-1 pb-1">
                <ThemeControl />
              </div>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            {/* v18 §4.3 — My Dashboard: a PERSONAL, purely navigational section,
                symmetric for all roles. */}
            <DropdownMenuGroup>
              <DropdownMenuLabel data-testid="menu-my-dashboard-section">My Dashboard</DropdownMenuLabel>
              {/* #96 — a real action: closes the menu and returns home. */}
              <DropdownMenuItem data-testid="menu-go-dashboard" onClick={() => onGoToDashboard?.()}>
                <GridIcon />
                Go to my dashboard
                <ScopeWord scope="personal" />
              </DropdownMenuItem>
              {/* SPEC-health-bar-visibility-toggle OQ-1 (a) — the personal settings
                  surface, in My Dashboard, not under the Administration shield. */}
              <DropdownMenuItem data-testid="menu-my-settings" onClick={onOpenMySettings}>
                <SlidersIcon />
                My settings
                <ScopeWord scope="personal" />
              </DropdownMenuItem>
              {!isAdmin && (
                <p data-testid="menu-dashboard-note" className="px-2 pb-2 pt-1 text-xs text-muted-foreground">
                  These tiles and categories are the shared homelab catalog, managed
                  by your admin. Favorite the ones you use most and arrange them on
                  your home screen.
                </p>
              )}
            </DropdownMenuGroup>

            {/* v12 §4.1 D3/D4 — Administration: GLOBAL, admin-only. The shield
                means exactly one thing — global state. */}
            {isAdmin && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel
                    data-testid="menu-administration-section"
                    className="flex items-center gap-1.5 text-warning-text"
                  >
                    <ShieldIcon />
                    Administration
                  </DropdownMenuLabel>
                  {/* Admin settings — global, cross-user state. */}
                  <DropdownMenuItem data-testid="menu-admin-settings" onClick={onOpenAdminSettings}>
                    <LibraryIcon />
                    Admin settings
                    <ScopeWord scope="global" />
                  </DropdownMenuItem>
                  {/* SPEC-kid-accounts K-1 — Accounts gets its own item. */}
                  {onOpenAccounts && (
                    <DropdownMenuItem data-testid="menu-accounts" onClick={onOpenAccounts}>
                      <PeopleIcon />
                      Accounts
                      <ScopeWord scope="global" />
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </>
            )}

            <DropdownMenuSeparator />

            {/* 8. Log out — destructive */}
            <DropdownMenuItem data-testid="menu-logout" variant="destructive" onClick={onLogout}>
              <LogoutIcon />
              Log out
            </DropdownMenuItem>
          </>
        )}
      </HeaderMenuContent>
    </DropdownMenu>
  );
}

// v18 A3 — the scope of an item, said at its end: "personal" (one user) or
// "global" (the whole household). Text, not a pill inside the item (spec §3.1).
function ScopeWord({ scope }: { scope: 'personal' | 'global' }) {
  return (
    <span
      className={`menu-scope-tag ml-auto pl-2 text-xs font-semibold uppercase tracking-wide ${
        scope === 'global' ? 'menu-scope-tag--global text-warning-text' : 'text-muted-foreground'
      }`}
    >
      {scope}
    </span>
  );
}
