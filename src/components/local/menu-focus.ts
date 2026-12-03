import { useCallback, useRef } from 'react';

// SPEC-design-system-v2-migration R3 — where focus goes when a registry
// dropdown menu closes, as homepad's own menus did (AC-B02):
// - Escape, or a press on the trigger: back to the trigger.
// - An item chosen: nowhere. The action decides (a settings panel or the
//   Library takes focus; arranging puts it on Done or the first box, #831).
// - A click elsewhere: nowhere, so the menu doesn't pull focus away from what
//   the person clicked.
// Base UI's default sends it to the trigger every time, which raced those
// actions for focus.
export function useMenuCloseFocus() {
  const reason = useRef<string>('');
  const onOpenChange = useCallback((open: boolean, details?: { reason?: string }) => {
    if (!open) reason.current = details?.reason ?? '';
  }, []);
  const finalFocus = useCallback(() => reason.current === 'escape-key' || reason.current === 'trigger-press', []);
  return { onOpenChange, finalFocus };
}
