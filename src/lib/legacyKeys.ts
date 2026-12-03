// SPEC-favorites-recents §4.5, AC-020 — keys the web app no longer reads.
// `homepad.recentlyOpened` held the Recently opened row's list (cap3, removed
// in 18.12.0); `homepad.openLog` was v14's usage log (removed with the Catalog
// in #412). Both are removed at start-up, once per page load. After the first
// load of 18.12.0 they are gone, so later loads remove nothing. Nothing is
// adopted or moved.
// SPEC-design-system-v2-migration §4.5 — `homepad.accent` held the accent
// picker's choice (removed in 18.15.0; homepad is indigo for everyone). It was
// only ever on the device, so deleting it is the whole migration.
export const LEGACY_KEYS = ['homepad.recentlyOpened', 'homepad.openLog', 'homepad.accent'] as const;

// removeLegacyKeys never throws: a storage call that fails (private mode,
// storage disabled) is ignored, and the app loads as usual.
export function removeLegacyKeys(storage: Pick<Storage, 'removeItem'> | null = safeLocalStorage()): void {
  if (!storage) return;
  for (const key of LEGACY_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      /* storage refused: nothing to clean up, nothing to break */
    }
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
