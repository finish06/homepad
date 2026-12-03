import { describe, expect, it } from 'vitest';
import {
  bandOf,
  countPhrase,
  isDown,
  statusBand,
  statusLine,
} from './statusBands';

// SPEC-group-header-collapse AC-002, AC-003, AC-004 — the one band module the
// health meter and the box header bar share.

describe('band mapping (AC-003)', () => {
  it('maps all five statuses to the meter bands: green, gray, red', () => {
    expect(statusBand).toEqual({ UP: 0, NOT_MONITORED: 1, UNKNOWN: 1, DOWN: 2, DEGRADED: 2 });
  });

  it('DEGRADED is red and UNKNOWN is gray; an unknown status string is gray', () => {
    expect(bandOf('DEGRADED')).toBe(2);
    expect(bandOf('UNKNOWN')).toBe(1);
    expect(bandOf('SOMETHING_NEW')).toBe(1);
    expect(bandOf('constructor')).toBe(1);
    expect(isDown('constructor')).toBe(false);
  });

  it('counts DOWN and DEGRADED as down, nothing else', () => {
    expect(['UP', 'DOWN', 'DEGRADED', 'UNKNOWN', 'NOT_MONITORED'].filter(isDown)).toEqual(['DOWN', 'DEGRADED']);
  });
});

describe('status line and count phrase (AC-001, AC-004)', () => {
  it('reads each status in its own word, in order, leaving out zeros', () => {
    expect(statusLine(['NOT_MONITORED', 'UNKNOWN', 'DEGRADED', 'DOWN', 'UP', 'UP'])).toBe(
      '2 up, 1 down, 1 degraded, 1 unknown, 1 not monitored',
    );
    expect(statusLine(['UP', 'DEGRADED'])).toBe('1 up, 1 degraded');
    expect(statusLine(['UNKNOWN'])).toBe('1 unknown');
    expect(statusLine([])).toBe('');
  });

  it('reads a status it does not know as unknown', () => {
    expect(statusLine(['SOMETHING_NEW', 'UNKNOWN'])).toBe('2 unknown');
  });

  it('says "1 app" for one and "N apps" otherwise', () => {
    expect(countPhrase(0)).toBe('0 apps');
    expect(countPhrase(1)).toBe('1 app');
    expect(countPhrase(6)).toBe('6 apps');
  });
});
