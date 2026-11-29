import { useCallback, useEffect, useRef, useState } from 'react';
import { saveHiddenWidgets } from './widgetsInfo';
import { legacyHidden, normalizeHidden, type WidgetKey } from './visibleWidgets';

// SPEC-health-widget §4.4 — the person's hidden widgets. It replaces
// healthBarPref.ts and showWidgetsPref.ts and keeps their shape:
//
// - the account's hiddenWidgets (GET /api/me) wins on every resolve;
// - localStorage `homepad:hidden-widgets` is only a first-paint cache, and is
//   read only when its user matches (the key is per device, not per person);
// - a failed PATCH rolls the state and the cache back to the stored list, so a
//   switch never claims a value the server doesn't hold (AC-017).
//
// With no new cache yet, the first paint seeds from the two old per-device
// keys, so the first paint after the upgrade matches the last one; they are
// removed once the new cache is written (AC-016).

export const CACHE_KEY = 'homepad:hidden-widgets';
const OLD_HEALTH_BAR_KEY = 'homepad:show-health-bar';
const OLD_SHOW_WIDGETS_KEY = 'homepad:show-widgets';

// The account as /api/me gives it. hiddenWidgets is missing from an 18.7 API
// (§4.3 rollout order); its old fields then say the same thing.
export type HiddenWidgetsAccount = {
  id: string;
  role: string;
  hiddenWidgets?: unknown;
  showHealthBar?: boolean;
  showWidgets?: boolean;
};

// fromAccount is the account's list, or null when the account says nothing.
function fromAccount(a: HiddenWidgetsAccount): WidgetKey[] | null {
  if (Array.isArray(a.hiddenWidgets)) return normalizeHidden(a.hiddenWidgets);
  if (typeof a.showHealthBar === 'boolean' || typeof a.showWidgets === 'boolean') {
    return legacyHidden(a.role, a.showHealthBar, a.showWidgets);
  }
  return null;
}

function readOldKey(key: string): boolean | undefined {
  const raw = localStorage.getItem(key);
  return raw === 'false' ? false : raw === 'true' ? true : undefined;
}

// loadCached is the first-paint list for this person: their cache, else the
// old keys, else the defaults (a kid hides health, an adult hides nothing).
// A storage throw falls back to the defaults.
export function loadCached(userId: string, role: string): WidgetKey[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const v = JSON.parse(raw) as { v?: number; user?: string; hidden?: unknown };
      if (v?.v === 1 && v.user === userId && Array.isArray(v.hidden)) return normalizeHidden(v.hidden);
    }
    // The old keys were per device, not per person. A kid never reads them:
    // on a shared device they may be an adult's choice.
    if (role === 'kid') return legacyHidden(role);
    return legacyHidden(role, readOldKey(OLD_HEALTH_BAR_KEY), readOldKey(OLD_SHOW_WIDGETS_KEY));
  } catch {
    return legacyHidden(role);
  }
}

function cache(userId: string, hidden: readonly WidgetKey[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ v: 1, user: userId, hidden }));
    localStorage.removeItem(OLD_HEALTH_BAR_KEY);
    localStorage.removeItem(OLD_SHOW_WIDGETS_KEY);
  } catch {
    /* storage unavailable — session-only is fine */
  }
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((k, i) => k === b[i]);

export function useHiddenWidgetsPref(
  account: HiddenWidgetsAccount,
): [WidgetKey[], (next: readonly string[]) => void, boolean, () => void] {
  const server = fromAccount(account);
  const serverKey = server ? server.join(',') : null;
  const [hidden, setHidden] = useState<WidgetKey[]>(() => server ?? loadCached(account.id, account.role));
  // True after the newest save failed and the screen went back (issue #777):
  // the settings say so instead of the switch flipping back silently. The
  // next change, a server sync, or closing the settings (clearSaveFailed)
  // clears it.
  const [saveFailed, setSaveFailed] = useState(false);
  // The live value, readable synchronously from the setter, so the PATCH is
  // never sent from inside a state updater (StrictMode runs those twice). It
  // is also the list the next save sends.
  const ref = useRef(hidden);
  // What the server is known to hold, which a failed save goes back to.
  const stored = useRef(hidden);
  // One save at a time, so the server applies them in the order they were
  // made. Each save sends the newest list (last write wins: changes made while
  // one is out are folded into the next). Every save ends: saveHiddenWidgets
  // gives up after SAVE_TIMEOUT_MS, so a request that never answers can't hold
  // back the ones after it.
  //
  // The hook serves one person for its life: App renders Home only for a
  // signed-in user, and every change of person goes through a screen without
  // it (signed out, or a join/reset link), so Home unmounts in between.
  const sending = useRef(false);
  const accountId = useRef(account.id);
  accountId.current = account.id;
  // Cleared on unmount: a save still out then changes nothing on screen.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (serverKey === null) return;
    // While a save is out, a sync can carry the list from before it;
    // adopting that would put it back on screen and send it as "newer". The
    // save's answer settles the screen. (Home reads /api/me once, at sign-in,
    // so in practice no sync lands mid-save.)
    if (sending.current) return;
    const list = normalizeHidden(serverKey ? serverKey.split(',') : []);
    ref.current = list;
    stored.current = list;
    setHidden((cur) => (same(cur, list) ? cur : list));
    cache(account.id, list);
    // The screen now shows what the server holds; an old failure is moot.
    setSaveFailed(false);
  }, [serverKey, account.id]);

  const apply = useCallback((v: WidgetKey[]) => {
    ref.current = v;
    setHidden(v);
    cache(accountId.current, v);
  }, []);

  const flush = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      let next = ref.current;
      for (;;) {
        let ok: boolean;
        try {
          ok = await saveHiddenWidgets(next);
        } catch {
          ok = false;
        }
        // Signed out meanwhile: this answer changes nothing on screen.
        if (!mounted.current) return;
        if (ok) stored.current = next;
        const now = ref.current;
        if (same(now, next)) {
          // AC-017 — once the newest save has answered, a refusal, a network
          // error or no answer puts back what the server holds.
          if (!ok) {
            apply(stored.current);
            setSaveFailed(true);
          }
          return;
        }
        // A newer list was made while this one was out. Send it even if it
        // matches what the server last confirmed: a save that failed or timed
        // out may still have been applied.
        next = now;
      }
    } finally {
      sending.current = false;
    }
  }, [apply]);

  const clearSaveFailed = useCallback(() => setSaveFailed(false), []);

  const set = useCallback(
    (nextRaw: readonly string[]) => {
      const next = normalizeHidden(nextRaw);
      if (same(ref.current, next)) return;
      setSaveFailed(false);
      // Optimistic: the widget and the switch move at once.
      apply(next);
      void flush();
    },
    [apply, flush],
  );

  return [hidden, set, saveFailed, clearSaveFailed];
}
