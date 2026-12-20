import { useCallback, useMemo, useRef } from 'react';

// SPEC-design-system-v2-migration R3 — where focus goes when a registry
// dropdown menu closes, as homepad's own menus did (AC-B02):
// - Escape, or a press on the trigger: back to the trigger.
// - An item chosen: nowhere. The action decides (a settings panel or the
//   Library takes focus; arranging puts it on Done or the first box, #831).
// - A click elsewhere: nowhere, so the menu doesn't pull focus away from what
//   the person clicked.
// Base UI's default sends it to the trigger every time, which raced those
// actions for focus.
//
// Base UI moves focus when the menu has finished closing, after its exit
// animation. If the person has moved on in the meantime (Escape on one adult's
// Manage menu, then a quick tap on the next adult's), pulling focus back to the
// old trigger closed the new menu at once (#897's browser gate, #898). So a
// closing menu returns focus only while it still owns it:
//   - no other popup is open (a menu, listbox, dialog or popover that doesn't
//     hold this menu; a backdrop is not a popup, #899. On iPadOS a tap
//     doesn't focus the button, so the new popup can be open while focus
//     still sits in the old one);
//   - and focus is still with this menu: nowhere (its popup was removed under
//     it), inside its own popup, or on its own trigger (a press on the trigger
//     focuses it in some browsers).
// Focus anywhere else, including another menu or another trigger, is never
// taken. The popup and the trigger are recorded when the menu starts to close,
// while both are still in the page.

const OPEN_POPUP = ':is([role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="presentation"])[data-open]';

// #899 — a backdrop is role="presentation" and data-open as well, but it is
// the page dimmed behind a popup, not a popup. Counting it, a menu inside a
// dialog never returned focus on Escape. Backdrops are known by name, not by
// shape: every backdrop in the app carries a `data-slot` ending in "-overlay"
// or "-backdrop" (the registry's dialog and sheet overlays, the status
// sheet's backdrop), and tests/infra/backdrop-slots.test.ts fails on one that
// doesn't. Anything else that is open still counts, so a backdrop without
// the name only costs a focus return (the safe way); it can never let a
// closing menu pull focus out of a new one (#898).
const BACKDROP = '[data-slot$="-overlay"], [data-slot$="-backdrop"]';

// The focused element, through open shadow roots.
export function deepActiveElement(doc: Document = document): Element | null {
  let a: Element | null = doc.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a;
}

export function shouldReturnFocus(active: Element | null, ownPopup: Element | null, ownTrigger: Element | null): boolean {
  const doc = active?.ownerDocument ?? document;
  const holdsUs = (p: Element) => (ownTrigger ? p.contains(ownTrigger) : false) || (ownPopup ? p.contains(ownPopup) : false);
  const otherOpen = [...doc.querySelectorAll(OPEN_POPUP)].some((p) => p !== ownPopup && !holdsUs(p) && !p.matches(BACKDROP));
  if (otherOpen) return false;
  if (!active || active === doc.body) return true;
  if (ownPopup?.contains(active)) return true;
  return !!ownTrigger && ownTrigger.contains(active);
}

type CloseDetails = { reason?: string; trigger?: Element; event?: Event };

// `returnAlso`: another reason this menu wants focus back on close (Gear: leaving
// arranging). It is still subject to the ownership check above.
export function useMenuCloseFocus(opts: { returnAlso?: () => boolean } = {}) {
  const reason = useRef<string>('');
  const popupRef = useRef<HTMLDivElement | null>(null);
  const closing = useRef<{ popup: Element | null; trigger: Element | null }>({ popup: null, trigger: null });
  const returnAlso = useRef(opts.returnAlso);
  returnAlso.current = opts.returnAlso;
  const onOpenChange = useCallback((open: boolean, details?: CloseDetails) => {
    if (open) return;
    reason.current = details?.reason ?? '';
    const target = details?.event?.target;
    const trigger = details?.trigger ?? (target instanceof Element ? target.closest('[aria-haspopup]') : null);
    closing.current = { popup: popupRef.current, trigger };
  }, []);
  const finalFocus = useCallback(() => {
    const also = returnAlso.current?.() ?? false;
    const wanted = reason.current === 'escape-key' || reason.current === 'trigger-press' || also;
    return wanted && shouldReturnFocus(deepActiveElement(), closing.current.popup ?? popupRef.current, closing.current.trigger);
  }, []);
  // Spread on the menu's content (DropdownMenuContent / HeaderMenuContent), so
  // the popup ref and finalFocus can't be wired apart.
  const contentProps = useMemo(() => ({ ref: popupRef, finalFocus }), [finalFocus]);
  return { onOpenChange, contentProps };
}
