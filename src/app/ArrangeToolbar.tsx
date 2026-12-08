import type { KeyboardEvent, Ref } from 'react';
import { Button } from '@/components/ui/button';
import { PencilIcon, PlusIcon, StarIcon } from '@/components/local/icons';

// SPEC-edit-mode-controls §4.3 (D-4, Q2 = A, Q3 = A) — the bar that says you
// are arranging and holds the way out. It replaces the arrange banner, in the
// banner's place, and sticks under the top bar while the page scrolls
// (.arrange-toolbar in index.css: solid --card with a --border rim, never
// glass; only the top bar is glass).
//
// Admin: "Editing for everyone" (the changes are to the shared catalog), Add
// apps, Add box and Done. Below 640px the words shorten to "For everyone",
// "+ Apps" and "+ Box" so the bar stays one line at 360 (UX §3); the buttons
// keep their names. Member: "Picking favorites" and Done. Kids get no bar
// (D-10): their header's "Pick favorites" toggle is the way in and out.
//
// role="toolbar", named "Arrange mode" (AC-018). Each button keeps its own tab
// stop, and Left / Right / Home / End also move between them. The label is
// plain text, not a live region: entering the mode is announced once, by focus
// landing on Done.

// No press nudge (AC-040: nothing moves; design-system #61). Below 640px the
// buttons are a little tighter, so "For everyone" and all three fit one line
// at 360 (AC-022).
const BTN = 'active:translate-y-0 max-sm:gap-1 max-sm:px-2';

export default function ArrangeToolbar({
  isAdmin,
  onDone,
  onAddApps,
  onAddBox,
  addAppsRef,
  addBoxRef,
}: {
  isAdmin: boolean;
  onDone: () => void;
  onAddApps: () => void;
  onAddBox: () => void;
  addAppsRef?: Ref<HTMLButtonElement>;
  addBoxRef?: Ref<HTMLButtonElement>;
}) {
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const n = buttons.length;
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : e.key === 'ArrowLeft' ? (i - 1 + n) % n : (i + 1) % n;
    buttons[j].focus();
  }
  return (
    <div role="toolbar" aria-label="Arrange mode" data-testid="arrange-toolbar" className="arrange-toolbar" onKeyDown={onKeyDown}>
      <p className="arrange-toolbar-label" data-testid="arrange-toolbar-label">
        {isAdmin ? (
          <>
            <PencilIcon className="arrange-toolbar-icon" />
            <span className="max-sm:hidden">Editing for everyone</span>
            <span className="sm:hidden">For everyone</span>
          </>
        ) : (
          <>
            <StarIcon className="arrange-toolbar-icon" />
            <span>Picking favorites</span>
          </>
        )}
      </p>
      {isAdmin && (
        <>
          <Button ref={addAppsRef} type="button" variant="outline" size="sm" className={BTN} aria-label="Add apps" data-testid="toolbar-add-apps" onClick={onAddApps}>
            <PlusIcon />
            <span className="sm:hidden">Apps</span>
            <span className="max-sm:hidden">Add apps</span>
          </Button>
          <Button ref={addBoxRef} type="button" variant="outline" size="sm" className={BTN} aria-label="Add box" data-testid="toolbar-add-box" onClick={onAddBox}>
            <PlusIcon />
            <span className="sm:hidden">Box</span>
            <span className="max-sm:hidden">Add box</span>
          </Button>
        </>
      )}
      <Button type="button" size="sm" className={BTN} data-testid="exit-edit-mode" onClick={onDone}>
        Done
      </Button>
    </div>
  );
}
