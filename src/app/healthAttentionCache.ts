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
