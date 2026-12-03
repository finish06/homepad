import { lazy, Suspense, useRef, useState } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import type { Account } from '../api';
import ChunkErrorBoundary from '../ui/ChunkErrorBoundary';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useMenuCloseFocus } from '@/components/local/menu-focus';

// SPEC-household-manage-adults UX §2 — the "Manage ▾" menu on every other
// adult's row (AC-010). It holds every adult action: the role change, Make a
// reset link and Remove. Nothing happens straight from the menu: the role and
// Remove items open a confirm, and Make a reset link opens its dialog.
//
// SPEC-password-reset-link UX §2.1 — "Make a reset link" sits second, after
// the role item and before the divider. It shows only on an adult with a
// password (AC-018, AC-021): an SSO-only account has nothing to reset, and an
// older API that omits hasPassword reads as no password. Your own row and kid
// rows have no menu, so they never show it (AC-003).
//
// SPEC-design-system-v2-migration R8 — the registry `dropdown-menu` (Base UI
// Menu), as the account menu (R3): Enter, Space or ↓ opens it on the first
// item; ↑/↓ wrap, Home/End jump; Escape closes it and returns focus here, and
// Base UI stops that Escape, so the Admin Panel stays open; Tab or a click
// outside closes it. It opens under the button, right-aligned, and flips above
// when there is no room below (Base UI's collision handling). The chevron turns
// in place: the button keeps its box (spec §3.1).
//
// The confirm loads on demand, like BackupSection's RestoreModal, so this
// module adds nothing to the entry chunk (UX §1). So does the reset-link
// dialog (SPEC-password-reset-link UX §1).
const AdultConfirm = lazy(() => import('./AdultConfirm'));
const ResetLinkDialog = lazy(() => import('./ResetLinkDialog'));

export type AdultAction = 'admin' | 'member' | 'remove';

export default function AdultRowMenu({
  account,
  pendingInvites,
  oidcEnabled,
  buttonRef,
  onRoleChanged,
  onRemoved,
  onStale,
}: {
  account: Account;
  // The pending invites this adult made, for the Remove confirm (Q3).
  pendingInvites: number;
  oidcEnabled: boolean;
  // AccountsSection keeps every Manage button, to move focus after a removal.
  buttonRef: (el: HTMLButtonElement | null) => void;
  onRoleChanged: (a: Account) => void;
  onRemoved: (a: Account) => void;
  // A confirm closed after a stale answer (last_admin, self, 404): reload.
  onStale: () => void;
}) {
  const [action, setAction] = useState<AdultAction | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  // An item opens a confirm or a dialog, which takes focus itself.
  const closeFocus = useMenuCloseFocus();

  function choose(a: AdultAction) {
    setAction(a);
  }

  const isAdmin = account.role === 'admin';
  const canReset = account.hasPassword === true;

  return (
    <div className="shrink-0">
      <DropdownMenu modal={false} loopFocus onOpenChange={closeFocus.onOpenChange}>
        <DropdownMenuTrigger
          ref={(el: HTMLButtonElement | null) => {
            btnRef.current = el;
            buttonRef(el);
          }}
          aria-label={`Manage ${account.name}`}
          render={<Button variant="outline" className="group/manage whitespace-nowrap" />}
        >
          Manage
          <ChevronDownIcon
            aria-hidden="true"
            className="transition-transform duration-(--duration-fast) group-data-popup-open/manage:rotate-180"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          finalFocus={closeFocus.finalFocus}
          aria-label={`Manage ${account.name}`}
          data-layer="admin-panel"
          align="end"
          className="min-w-50"
        >
          <DropdownMenuItem onClick={() => choose(isAdmin ? 'member' : 'admin')}>
            {isAdmin ? 'Make member' : 'Make admin'}
          </DropdownMenuItem>
          {canReset && <DropdownMenuItem onClick={() => setResetOpen(true)}>Make a reset link</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => choose('remove')}>
            {`Remove ${account.name}…`}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {action && (
        <ChunkErrorBoundary
          onClose={() => {
            setAction(null);
            btnRef.current?.focus();
          }}
        >
        <Suspense fallback={null}>
          <AdultConfirm
            action={action}
            account={account}
            pendingInvites={pendingInvites}
            oidcEnabled={oidcEnabled}
            onCancel={() => {
              setAction(null);
              btnRef.current?.focus();
            }}
            onStale={() => {
              setAction(null);
              onStale();
            }}
            onDone={(updated) => {
              setAction(null);
              if (action === 'remove') {
                onRemoved(account);
              } else {
                onRoleChanged(updated);
                btnRef.current?.focus();
              }
            }}
          />
        </Suspense>
        </ChunkErrorBoundary>
      )}

      {resetOpen && (
        <ChunkErrorBoundary
          onClose={() => {
            setResetOpen(false);
            btnRef.current?.focus();
          }}
        >
        <Suspense fallback={null}>
          <ResetLinkDialog
            account={account}
            // UX §5 — on close, focus returns to this row's Manage button.
            onClose={() => {
              setResetOpen(false);
              btnRef.current?.focus();
            }}
            onGone={onStale}
          />
        </Suspense>
        </ChunkErrorBoundary>
      )}
    </div>
  );
}
