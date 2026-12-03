import { useEffect, useRef, useState } from 'react';
import type { User } from '../api';
import LauncherTrigger from '../launcher/LauncherTrigger';
import { useServicesContext } from '../services';
import UserMenu from './UserMenu';
import { CONTENT_WIDTH } from '../lib/layout';
import { focusFirstMenuItem, useMenuKeys } from '../ui/useMenuKeys';
import type { RefreshOutcome } from '../services';

// v13 — render the elapsed-since-last-refresh label. Seconds for the first
// minute, then whole minutes, capped at "5m+" so the text can never grow without
// bound (AC-004/AC-005). `seconds` is clamped at 0 so a tiny clock skew can't
// produce a negative.
export function formatUpdatedAgo(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m >= 5) return '5m+ ago';
  return `${m}m ago`;
}

// v13 — the "Updated X ago" freshness indicator. Reads the provider's
// lastUpdatedAt and self-ticks once a second (≤2s granularity, AC-004) so the
// label counts up in real time without any new fetch. Renders nothing until the
// first successful load (or when no provider is present — isolated tests).
//
// SPEC-ui-quick-wins §3.2 / AC-004..AC-006 — it is also the refresh control:
// a click (or Enter/Space, it is a native button) calls the provider's
// refresh(), the same call as the health panel's "Retry now", de-duped there
// (AC-005). While it runs the label reads "Refreshing…" and is aria-busy and
// aria-disabled. aria-disabled, not `disabled`, so a keyboard user's focus
// stays on it instead of falling to <body>; a click while busy is ignored.
// The outcome is spoken through a polite live region. The counter resets only
// on "refreshed": the provider reloads only then (SPEC-v24 §12.3). Kids never
// get here (the kid header has no freshness label, and the POST is
// kid-forbidden).
const REFRESH_WORDS: Record<RefreshOutcome, string> = {
  refreshed: 'Status refreshed',
  unreachable: "Couldn't reach the status source",
  'still-stale': 'Checked — nothing newer yet',
};

function LastUpdated() {
  const ctx = useServicesContext();
  const lastUpdatedAt = ctx?.lastUpdatedAt ?? null;
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  // The "Updated …" part of the accessible name, frozen while the button has
  // focus: the visible text ticks every second, and a focused control whose
  // name keeps changing is re-announced by some screen readers. null = not
  // focused (the name follows the live label).
  const [heldAgo, setHeldAgo] = useState<string | null>(null);

  useEffect(() => {
    if (lastUpdatedAt == null) return;
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [lastUpdatedAt]);

  // A refresh that lands resets lastUpdatedAt; re-read the clock at once so
  // the label says "just now" without waiting for the next tick. A held name
  // moves with it: the data really did change.
  useEffect(() => {
    setNow(Date.now());
    if (lastUpdatedAt != null) setHeldAgo((h) => (h === null ? null : formatUpdatedAgo((Date.now() - lastUpdatedAt) / 1000)));
  }, [lastUpdatedAt]);

  async function onRefresh() {
    if (!ctx || busy) return;
    setBusy(true);
    setSaid('');
    let outcome: RefreshOutcome;
    try {
      outcome = await ctx.refresh();
    } catch {
      outcome = 'unreachable';
    }
    setBusy(false);
    setSaid(REFRESH_WORDS[outcome]);
  }

  if (lastUpdatedAt == null) return null;
  const ago = formatUpdatedAgo((now - lastUpdatedAt) / 1000);
  return (
    <>
      <button
        type="button"
        data-testid="status-last-updated"
        aria-label={busy ? 'Refreshing status' : `Updated ${heldAgo ?? ago}. Refresh status`}
        onFocus={() => setHeldAgo(ago)}
        onBlur={() => setHeldAgo(null)}
        aria-busy={busy || undefined}
        aria-disabled={busy || undefined}
        title="Refresh status"
        onClick={() => void onRefresh()}
        className="hidden min-h-[44px] whitespace-nowrap rounded-md px-1.5 text-xs text-neutral-500 outline-hidden transition hover:text-neutral-800 hover:underline focus-visible:ring-2 focus-visible:ring-(--accent-ui) aria-disabled:cursor-progress aria-disabled:no-underline sm:inline dark:text-neutral-400 dark:hover:text-neutral-100"
      >
        {busy ? 'Refreshing…' : `Updated ${ago}`}
      </button>
      <span data-testid="status-refresh-live" role="status" aria-live="polite" className="sr-only">
        {said}
      </span>
    </>
  );
}

// v7 §6.1 — the decluttered top bar: a gradient "homepad" wordmark on the left
// and the single avatar UserMenu on the right. v8 §4.2 slots the launcher
// trigger between them (wordmark · search · avatar). v13 adds a small "Updated X
// ago" freshness label next to the avatar. The sticky/blur bar chrome is
// retained; everything else that used to live here moved into the menu.
// v17 — the header alert bell. Quiet at rest (no badge at 0 unread); a numeric
// bubble appears at ≥1, capped at "99+". Sits between the ⌘K trigger and the
// avatar (AC-001). aria-label carries the unread count for screen readers
// (AC-002). `bellRef` lets Home restore focus here when the panel closes.
function AlertBell({
  count,
  onClick,
  bellRef,
}: {
  count: number;
  onClick: () => void;
  bellRef?: React.Ref<HTMLButtonElement>;
}) {
  const label = count > 0 ? `Alert history, ${count} unread` : 'Alert history';
  return (
    <button
      ref={bellRef}
      type="button"
      data-testid="alert-bell"
      aria-label={label}
      onClick={onClick}
      className="alert-bell"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="alert-bell-glyph">
        <path
          d="M10 2a5 5 0 00-5 5v2.6l-1.1 2.2A1 1 0 004.8 14h10.4a1 1 0 00.9-1.4L15 9.6V7a5 5 0 00-5-5zm0 16a2.5 2.5 0 002.45-2h-4.9A2.5 2.5 0 0010 18z"
          fill="currentColor"
        />
      </svg>
      {count > 0 && (
        <span data-testid="alert-bell-badge" aria-hidden="true" className="alert-bell-badge">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
}

// v18 — the Gear menu trigger. Opens a dropdown with all edit-dashboard actions
// for the current user's role (replacing #166's bare Arrange toggle). The icon
// highlights whenever any edit mode is active (arrange OR editMode), so the
// ambient "editing is on" signal survives the menu being closed (D7). The
// `aria-haspopup="menu"` here replaces the old `aria-pressed` toggle (D1).
function GearMenuTrigger({
  anyModeActive,
  open,
  triggerRef,
  onClick,
}: {
  anyModeActive: boolean;
  open: boolean;
  triggerRef: React.Ref<HTMLButtonElement>;
  onClick: () => void;
}) {
  return (
    <button
      ref={triggerRef}
      type="button"
      data-testid="settings-gear"
      aria-label="Dashboard menu"
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={onClick}
      className={`flex h-11 w-11 items-center justify-center rounded-full outline-hidden transition hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-(--accent-ui) dark:hover:bg-neutral-800 ${
        anyModeActive
          ? 'gear-active'
          : 'text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200'
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-5 w-5">
        <circle cx="12" cy="12" r="3" />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
        />
      </svg>
    </button>
  );
}

// v18 — the Gear dropdown. Carries every edit-dashboard action, grouped into an
// unlabeled personal section (all users) and an amber "Admin editing" section
// (admins only), reusing the UserMenu shield/amber visual language (D2). Toggle
// items (Arrange tiles, Edit tiles) show a trailing checkmark when active and,
// like the direct actions, close the menu on click (D9 revised). `onClose` fires
// on outside click and Escape.
function GearMenu({
  isAdmin,
  editMode,
  triggerRef,
  onAddApps,
  onAddCustomApp,
  onToggleEdit,
  onClose,
}: {
  isAdmin: boolean;
  editMode: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onAddApps: () => void;
  onAddCustomApp: () => void;
  onToggleEdit: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Close on outside click + Escape (same pattern as UserMenu). The trigger is
  // excluded from the outside-click check so a click on the gear to dismiss the
  // menu doesn't close-then-immediately-reopen via the trigger's own toggle.
  // Escape additionally restores focus to the gear (A9); an outside click does
  // not steal focus from wherever the user clicked.
  useEffect(() => {
    function onDocPointer(e: MouseEvent) {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !triggerRef.current?.contains(t)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('mousedown', onDocPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose, triggerRef]);

  // On open, move focus into the menu (first item) so keyboard users land inside
  // the popup — standard menu pattern, mirrors UserMenu.
  //
  // SPEC-ui-quick-wins AC-010 — arrows, Home and End come from the hook the user
  // menu uses, which walks the "Arrange apps" menuitemcheckbox too. For a
  // member that checkbox is now the first item (AC-017), so "first" must count
  // it: a menuitem-only query would leave focus on the gear.
  useEffect(() => {
    focusFirstMenuItem(menuRef.current);
  }, []);
  const onMenuKeyDown = useMenuKeys(menuRef);

  function act(fn: () => void) {
    fn();
    onClose();
  }

  return (
    <div
      ref={menuRef}
      data-testid="gear-menu"
      role="menu"
      aria-label="Dashboard menu"
      onKeyDown={onMenuKeyDown}
      className="gear-menu"
    >
      {/* Personal section — all users. */}
      <div data-testid="gear-menu-section-personal" className="menu-section-label">
        My Dashboard
      </div>

      {/* SPEC-ui-quick-wins AC-017 (decided §7 Q3) — admins only. Adding from
          the Library is admin-only on the server since 18.0.0, so a member's
          every Add got a 403 and the UI said nothing. A member keeps "Arrange
          apps" below (v29 AC-005). Supersedes v18-gear-edit-menu A2 and D4 for
          members; kids have no Gear at all. */}
      {isAdmin && (
        <button
          type="button"
          role="menuitem"
          data-testid="gear-add-apps"
          onClick={() => act(onAddApps)}
          className="menu-item"
        >
          <PlusIcon />
          Add apps
        </button>
      )}

      {/* SPEC-density-to-my-settings AC-007 / OQ-3 — "Arrange apps" (was "Edit
          dashboard") sits directly under "Add apps", with no section header
          between them. Caleb's call 2026-09-23: group by the TASK, not by the
          permission, so the two things an admin does to their grid are
          adjacent.

          v29 / SPEC-v29-favorite-star-arrange-only AC-005 — this is now visible
          to EVERY user, which reverses SPEC-density-to-my-settings AC-008 and
          TC-006 ("admin-only"). Deliberate: v29 makes the favorite ★ selectable
          only in arrange mode, and favoriting is per-user, so leaving the mode
          admin-only would have removed favoriting from every non-admin.

          What the mode GRANTS is still split by role inside AppGrid — a
          non-admin gets the ★ and nothing else, because box drag, category CRUD
          and tile edit are `requireAdmin` server-side. The personal/admin
          boundary moved from "who can open the mode" to "what the mode
          contains", which is the OQ-3 question. */}
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={editMode}
        data-testid="gear-edit-dashboard"
        onClick={() => act(onToggleEdit)}
        className="menu-item"
      >
        <ArrangeIcon />
        Arrange apps
        {editMode && <span className="menu-check" aria-hidden="true">✓</span>}
      </button>

      {/* Admin editing section — admins only, amber/shield (D2/D5/D6). */}
      {isAdmin && (
        <>
          <div className="menu-sep" />
          <div data-testid="gear-menu-section-admin" className="menu-administration-section">
            <ShieldIcon />
            Admin editing
          </div>

          <button
            type="button"
            role="menuitem"
            data-testid="gear-add-custom-app"
            onClick={() => act(onAddCustomApp)}
            className="menu-item"
          >
            <PlusIcon />
            Add custom app
          </button>

        </>
      )}
    </div>
  );
}

// v18 menu icons — inline SVGs, aria-hidden; the item text carries the meaning.
function PlusIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="menu-icon">
      <circle cx="12" cy="12" r="9" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v8M8 12h8" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="menu-icon" style={{ opacity: 1 }}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
    </svg>
  );
}

// Edit-dashboard (rearrange) icon — a 4-arrow move glyph, signalling drag-to-
// reorder, aria-hidden; the item text carries the meaning.
function ArrangeIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="menu-icon">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4" />
    </svg>
  );
}

// SPEC-kid-accounts — favorites are per-user and a kid may set them (D3), but
// v29 makes the ★ a control only in a deliberate mode, so a stray tap on an
// iPad can't silently unpin. Kids have no Gear to reach "Arrange apps", so the
// mode gets this one toggle. For a non-admin the mode grants the ★ and nothing
// else (AppGrid: `editing` stays admin-only), so it can't offer a write that
// would 403.
function KidFavoritesToggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      data-testid="kid-favorites-toggle"
      aria-pressed={on}
      aria-label="Pick favorites"
      title={on ? 'Done picking favorites' : 'Pick favorites'}
      onClick={onClick}
      className={`kid-fav-toggle flex h-11 w-11 items-center justify-center rounded-full outline-hidden transition focus-visible:ring-2 focus-visible:ring-(--accent-ui) ${
        on
          ? 'bg-amber-100 text-amber-700 dark:bg-amber-400/20 dark:text-amber-300'
          : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200'
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinejoin="round" d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
      </svg>
    </button>
  );
}

export default function AppHeader({
  user,
  editMode = false,
  onToggleEdit = () => {},
  onOpenLibrary = () => {},
  onOpenCustomAppForm = () => {},
  onOpenAdminSettings,
  onOpenMySettings,
  onOpenAccounts,
  onGoToDashboard,
  onLogout,
  alertCount,
  onAlertClick,
  bellRef,
}: {
  user: User;
  editMode?: boolean;
  onToggleEdit?: () => void;
  onOpenLibrary?: () => void;
  onOpenCustomAppForm?: () => void;
  onOpenAdminSettings: () => void;
  onOpenMySettings: () => void;
  onOpenAccounts?: () => void;
  onGoToDashboard: () => void;
  onLogout: () => void;
  alertCount: number;
  onAlertClick: () => void;
  bellRef?: React.Ref<HTMLButtonElement>;
}) {
  // v18 — the Gear owns its own dropdown open-state here. Escape restores focus
  // to the trigger (gearRef); every action closes the menu via onClose.
  const [gearOpen, setGearOpen] = useState(false);
  const gearRef = useRef<HTMLButtonElement>(null);
  const isAdmin = user.role === 'admin';
  // SPEC-kid-accounts UX §5 — the kid header is the wordmark, ⌘K and the kid's
  // menu. No Gear (edit mode, Add apps, Add custom app), no alert bell and no
  // freshness label: a child has nothing to act on there. The one personal
  // write a kid has, favorites (D3), gets its own toggle.
  const isKid = user.role === 'kid';

  // Escape's focus-restore is handled inside GearMenu; closing here just drops
  // the open-state so an outside click doesn't yank focus back to the gear.
  function closeGear() {
    setGearOpen(false);
  }

  // R2 — the one glass surface. The light glass rim is faint on the light
  // ground, so a small elevation shadow marks the edge; with "reduce
  // transparency" the bar is solid.
  return (
    <header className="sticky top-0 z-20 border-b border-(--glass-border) bg-(--glass-bg) shadow-(--elevation-sm) backdrop-blur-(--glass-blur) backdrop-saturate-(--glass-saturate) [@media(prefers-reduced-transparency:reduce)]:border-border [@media(prefers-reduced-transparency:reduce)]:bg-card [@media(prefers-reduced-transparency:reduce)]:backdrop-filter-none">
      {/* 16.5.1 — the search trigger must sit on the row's true centre line.
          This was `justify-between` with three children, which distributes the
          GAPS evenly and only centres the middle child when the flanking items
          happen to be equal width. They never are: a short wordmark on the left
          against LastUpdated + gear + bell + avatar on the right pushed the
          trigger 91px left at every width. Giving both sides `flex-1` makes
          them claim equal space regardless of content, so the middle child
          lands on centre. min-w-0 lets them shrink rather than shove it.

          #774 — but from 640 up, a side never shrinks below its content: at
          768 with web search on, the right cluster outgrew its half and slid
          under the pill. Now the pill moves off centre only when a side needs
          the room, and shrinks (its label truncates) only when both do.
          Phones keep min-w-0 (#405); there the pill is icon-only. */}
      <div className={`${CONTENT_WIDTH} flex items-center gap-3 py-3`}>
        <div className="flex min-w-0 flex-1 items-center sm:min-w-fit">
          <span className="wordmark">homepad</span>
        </div>
        <LauncherTrigger />
        <div className="flex min-w-0 flex-1 items-center justify-end gap-3 sm:min-w-fit">
          {isKid ? (
            <KidFavoritesToggle on={editMode} onClick={onToggleEdit} />
          ) : (
            <>
              <LastUpdated />
              <div className="relative">
                <GearMenuTrigger
                  anyModeActive={editMode}
                  open={gearOpen}
                  triggerRef={gearRef}
                  onClick={() => setGearOpen((o) => !o)}
                />
                {gearOpen && (
                  <GearMenu
                    isAdmin={isAdmin}
                    editMode={editMode}
                    triggerRef={gearRef}
                    onAddApps={onOpenLibrary}
                    onAddCustomApp={onOpenCustomAppForm}
                    onToggleEdit={onToggleEdit}
                    onClose={closeGear}
                  />
                )}
              </div>
              <AlertBell count={alertCount} onClick={onAlertClick} bellRef={bellRef} />
            </>
          )}
          <UserMenu
            user={user}
            onOpenAdminSettings={onOpenAdminSettings}
            onOpenMySettings={onOpenMySettings}
            onOpenAccounts={onOpenAccounts}
            onGoToDashboard={onGoToDashboard}
            onLogout={onLogout}
          />
        </div>
      </div>
    </header>
  );
}
