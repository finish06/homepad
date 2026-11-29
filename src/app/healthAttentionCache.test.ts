// SPEC-health-triage §4.2, AC-024 — the load reserve's cache: per user, "the
// row was shown", and a storage throw is just "no cache" (TC-021).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HEALTH_ATTENTION_KEY, readRowShown, writeRowShown } from './healthAttentionCache';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('healthAttentionCache', () => {
  it('writes and reads per user', () => {
    writeRowShown('u1', true);
    expect(JSON.parse(localStorage.getItem(HEALTH_ATTENTION_KEY)!)).toEqual({ v: 1, user: 'u1', shown: true });
    expect(readRowShown('u1')).toBe(true);
    writeRowShown('u1', false);
    expect(readRowShown('u1')).toBe(false);
  });

  it("ignores another user's cache, a bad entry and no user", () => {
    writeRowShown('u1', true);
    expect(readRowShown('u2')).toBe(false);
    expect(readRowShown(undefined)).toBe(false);
    localStorage.setItem(HEALTH_ATTENTION_KEY, '{nope');
    expect(readRowShown('u1')).toBe(false);
    localStorage.setItem(HEALTH_ATTENTION_KEY, JSON.stringify({ v: 2, user: 'u1', shown: true }));
    expect(readRowShown('u1')).toBe(false);
  });

  it('a storage throw means no cache and no error', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => writeRowShown('u1', true)).not.toThrow();
    expect(readRowShown('u1')).toBe(false);
  });
});
