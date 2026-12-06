import { describe, expect, it } from 'vitest';
import { fillValue, parseQuery, STATUS_API } from './parseQuery';

// SPEC-command-palette-actions §5.1, AC-017–AC-024, §8 — the pure query
// parser. No DOM, no services: what the box says, read into a mode, the text
// left to rank, and the filters.

describe('parseQuery — plain text', () => {
  it('an empty box is search mode with nothing in it', () => {
    expect(parseQuery('')).toMatchObject({
      mode: 'search',
      text: '',
      status: [],
      groups: [],
      favorite: false,
      completing: null,
      errors: [],
      hasFilters: false,
    });
  });

  it('text is trimmed and kept as typed', () => {
    const p = parseQuery('  jelly fin  ');
    expect(p.text).toBe('jelly fin');
    expect(p.hasFilters).toBe(false);
  });

  it('an unknown key with a colon is ordinary text (D-8: "a:b" still matches)', () => {
    expect(parseQuery('a:b')).toMatchObject({ text: 'a:b', hasFilters: false });
    expect(parseQuery('http://x')).toMatchObject({ text: 'http://x', hasFilters: false });
  });

  it('a quoted "status:down" is text, not a filter (§8)', () => {
    expect(parseQuery('"status:down"')).toMatchObject({ text: 'status:down', status: [], hasFilters: false });
  });
});

describe('parseQuery — > for actions (AC-023)', () => {
  it('a leading > switches to actions mode, the rest is the text', () => {
    expect(parseQuery('>')).toMatchObject({ mode: 'actions', text: '' });
    expect(parseQuery('>dark')).toMatchObject({ mode: 'actions', text: 'dark' });
    expect(parseQuery('> admin ')).toMatchObject({ mode: 'actions', text: 'admin' });
  });

  it('filters are not read after > (AC-023)', () => {
    expect(parseQuery('>status:down')).toMatchObject({ mode: 'actions', text: 'status:down', status: [], hasFilters: false });
  });

  it('> in the middle is plain text (§8)', () => {
    expect(parseQuery('plex > 2')).toMatchObject({ mode: 'search', text: 'plex > 2' });
  });
});

describe('parseQuery — status: (AC-017)', () => {
  it('takes the five values', () => {
    for (const v of ['down', 'slow', 'online', 'unmonitored', 'unknown'] as const) {
      expect(parseQuery(`status:${v}`).status).toEqual([v]);
    }
  });

  it('takes the aliases degraded, up and not-monitored', () => {
    expect(parseQuery('status:degraded').status).toEqual(['slow']);
    expect(parseQuery('status:up').status).toEqual(['online']);
    expect(parseQuery('status:not-monitored').status).toEqual(['unmonitored']);
  });

  it('ignores case in the key and the value', () => {
    expect(parseQuery('STATUS:Down').status).toEqual(['down']);
  });

  it('two status: tokens mean either one, without repeats', () => {
    expect(parseQuery('status:down status:slow').status).toEqual(['down', 'slow']);
    expect(parseQuery('status:down status:DOWN').status).toEqual(['down']);
  });

  it('mixes with text', () => {
    expect(parseQuery('status:down son')).toMatchObject({ status: ['down'], text: 'son', hasFilters: true });
    expect(parseQuery('son status:down')).toMatchObject({ status: ['down'], text: 'son' });
  });

  it('maps to the API values', () => {
    expect(STATUS_API).toEqual({
      down: 'DOWN',
      slow: 'DEGRADED',
      online: 'UP',
      unmonitored: 'NOT_MONITORED',
      unknown: 'UNKNOWN',
    });
  });

  it('a bad value is an error, not text (AC-022)', () => {
    const p = parseQuery('status:sleepy');
    expect(p.errors).toEqual([{ token: 'status:sleepy', kind: 'status', value: 'sleepy' }]);
    expect(p.status).toEqual([]);
    expect(p.hasFilters).toBe(true);
  });

  it('a value still being typed at the end completes instead of failing', () => {
    expect(parseQuery('status:do')).toMatchObject({ completing: 'status', partial: 'do', errors: [] });
    // Once a space follows it, it is finished, and wrong.
    expect(parseQuery('status:do ').errors).toHaveLength(1);
  });
});

describe('parseQuery — group: (AC-018)', () => {
  it('keeps a lower-case prefix', () => {
    expect(parseQuery('group:Med').groups).toEqual(['med']);
  });

  it('a quoted name with spaces is one value', () => {
    expect(parseQuery('group:"Home Media"')).toMatchObject({ groups: ['home media'], text: '' });
  });

  it('an unclosed quote while typing still reads as the value', () => {
    expect(parseQuery('group:"home me').groups).toEqual(['home me']);
  });

  it('two group: tokens mean either one', () => {
    expect(parseQuery('group:media group:network').groups).toEqual(['media', 'network']);
  });
});

describe('parseQuery — is:favorite (AC-019)', () => {
  it('takes favorite, fav and starred', () => {
    for (const v of ['favorite', 'fav', 'starred', 'FAVORITE']) expect(parseQuery(`is:${v}`).favorite).toBe(true);
  });

  it('anything else is an error', () => {
    expect(parseQuery('is:pinned').errors).toEqual([{ token: 'is:pinned', kind: 'is', value: 'pinned' }]);
  });
});

describe('parseQuery — completing a bare key (AC-024, §8)', () => {
  it('a bare status: or group: is being completed', () => {
    expect(parseQuery('status:')).toMatchObject({ completing: 'status', partial: '', hasFilters: true });
    expect(parseQuery('group:')).toMatchObject({ completing: 'group', partial: '' });
  });

  it('only spaces after the key is the bare key (§8)', () => {
    expect(parseQuery('status: ')).toMatchObject({ completing: 'status', partial: '' });
  });

  it('a bare key with words after it is not being typed: it is left out', () => {
    expect(parseQuery('status: down')).toMatchObject({ completing: null, status: [], text: 'down', hasFilters: false });
    expect(parseQuery('group: media son')).toMatchObject({ completing: null, groups: [], text: 'media son' });
  });

  it('a name from Object.prototype is not a status', () => {
    for (const v of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const p = parseQuery(`status:${v} `);
      expect(p.status, v).toEqual([]);
      expect(p.errors, v).toEqual([{ token: `status:${v}`, kind: 'status', value: v.toLowerCase() }]);
    }
  });

  it('different keys combine', () => {
    expect(parseQuery('status:down group:media is:fav plex')).toMatchObject({
      status: ['down'],
      groups: ['media'],
      favorite: true,
      text: 'plex',
      completing: null,
    });
  });
});

describe('fillValue — a picked value replaces what was being typed (AC-024)', () => {
  it('fills a bare key at the end and adds a space', () => {
    expect(fillValue('group:', 'group:network')).toBe('group:network ');
    expect(fillValue('son status:', 'status:down')).toBe('son status:down ');
  });

  it('replaces a half-typed value', () => {
    expect(fillValue('status:do', 'status:down')).toBe('status:down ');
  });

  it('with nothing to complete at the end, adds the value', () => {
    expect(fillValue('son', 'status:down')).toBe('son status:down ');
  });
});
