// SPEC-favorites-recents AC-020 (TC-011) — the old Recently opened keys go.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LEGACY_KEYS, removeLegacyKeys } from './legacyKeys';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('removeLegacyKeys (AC-020)', () => {
  it('removes homepad.recentlyOpened and homepad.openLog, and nothing else', () => {
    localStorage.setItem('homepad.recentlyOpened', JSON.stringify(['a', 'b']));
    localStorage.setItem('homepad.openLog', '{}');
    localStorage.setItem('homepad.gridShape', 'keep');
    removeLegacyKeys();
    expect(localStorage.getItem('homepad.recentlyOpened')).toBeNull();
    expect(localStorage.getItem('homepad.openLog')).toBeNull();
    expect(localStorage.getItem('homepad.gridShape')).toBe('keep');
    expect(LEGACY_KEYS).toEqual(['homepad.recentlyOpened', 'homepad.openLog', 'homepad.accent']);
  });

  // SPEC-design-system-v2-migration §4.5 — the accent picker's stored choice
  // goes too, whatever it held; nothing reads it any more.
  it('removes a stored accent choice (homepad.accent), valid or not', () => {
    for (const v of ['purple', 'indigo', 'junk', '']) {
      localStorage.setItem('homepad.accent', v);
      removeLegacyKeys();
      expect(localStorage.getItem('homepad.accent')).toBeNull();
    }
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('is harmless when the keys are already gone', () => {
    expect(() => removeLegacyKeys()).not.toThrow();
    expect(localStorage.length).toBe(0);
  });

  it('a throwing removeItem breaks nothing, and the other key still goes', () => {
    const removed: string[] = [];
    const storage = {
      removeItem: (k: string) => {
        if (k === 'homepad.recentlyOpened') throw new Error('SecurityError');
        removed.push(k);
      },
    };
    expect(() => removeLegacyKeys(storage)).not.toThrow();
    expect(removed).toEqual(['homepad.openLog', 'homepad.accent']);
  });

  it('no storage at all: nothing happens', () => {
    expect(() => removeLegacyKeys(null)).not.toThrow();
  });

  it('a window whose localStorage getter throws: nothing happens', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(() => removeLegacyKeys()).not.toThrow();
  });

  it('runs at start-up, before the app renders (main.tsx)', () => {
    const main = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8');
    const call = main.indexOf('removeLegacyKeys()');
    expect(call).toBeGreaterThan(-1);
    expect(call).toBeLessThan(main.indexOf('.render('));
  });
});
