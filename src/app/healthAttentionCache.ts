// SPEC-health-triage §4.2 (#745) — whether the attention row was drawn after
// this user's last services load, so the next load can hold its space and the
// page doesn't move when it arrives. `shown` is "the row was drawn" (variant
// attention), never "attention > 0": a STALE load with services down draws no
// row. Another user's entry, a bad one or a storage throw reads as false.
export const HEALTH_ATTENTION_KEY = 'homepad:health-attention';

export function readRowShown(userId: string | undefined): boolean {
  if (!userId) return false;
  try {
    const raw = localStorage.getItem(HEALTH_ATTENTION_KEY);
    if (!raw) return false;
    const v = JSON.parse(raw) as { v?: unknown; user?: unknown; shown?: unknown };
    return v?.v === 1 && v.user === userId && v.shown === true;
  } catch {
    return false;
  }
}

export function writeRowShown(userId: string | undefined, shown: boolean): void {
  if (!userId) return;
  try {
    localStorage.setItem(HEALTH_ATTENTION_KEY, JSON.stringify({ v: 1, user: userId, shown }));
  } catch {
    // No cache means no reserve next time; nothing breaks.
  }
}

// #819 — this user's last loaded subline, so the next load's subline holds
// its height instead of the worst case, which is two lines on a phone and
// left a blank line under one-line copy. Another user's entry, a bad one or
// a storage throw reads as null: the caller falls back to the worst case.
export const HEALTH_SUBLINE_KEY = 'homepad:health-subline';

export function readSubline(userId: string | undefined): string | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(HEALTH_SUBLINE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { v?: unknown; user?: unknown; text?: unknown };
    return v?.v === 1 && v.user === userId && typeof v.text === 'string' && v.text ? v.text : null;
  } catch {
    return null;
  }
}

export function writeSubline(userId: string | undefined, text: string): void {
  if (!userId) return;
  try {
    localStorage.setItem(HEALTH_SUBLINE_KEY, JSON.stringify({ v: 1, user: userId, text }));
  } catch {
    // No cache means the worst-case reserve next time; nothing breaks.
  }
}
