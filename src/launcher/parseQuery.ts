import type { ServiceStatus } from '../api';

// SPEC-command-palette-actions §5.1 — what the Ctrl-K box says, read into a
// mode, the text left to rank, and the filters. Pure: no DOM, no services.
// Only three keys are filters (D-8): `status:`, `group:` and `is:`. Anything
// else with a colon is ordinary text, so a name like "a:b" still matches.

export type StatusKey = 'down' | 'slow' | 'online' | 'unmonitored' | 'unknown';

// The five values in the order the palette lists them (AC-024).
export const STATUS_KEYS: readonly StatusKey[] = ['down', 'slow', 'online', 'unmonitored', 'unknown'];

// AC-017 — the words, and the aliases people already use.
export const STATUS_ALIASES: Record<string, StatusKey> = {
  down: 'down',
  slow: 'slow',
  degraded: 'slow',
  online: 'online',
  up: 'online',
  unmonitored: 'unmonitored',
  'not-monitored': 'unmonitored',
  unknown: 'unknown',
};

// §5.1 — what each one means in the API's terms.
export const STATUS_API: Record<StatusKey, ServiceStatus> = {
  down: 'DOWN',
  slow: 'DEGRADED',
  online: 'UP',
  unmonitored: 'NOT_MONITORED',
  unknown: 'UNKNOWN',
};

// AC-019 — is:favorite, and its short and other spellings.
const FAVORITE_WORDS = ['favorite', 'favourite', 'fav', 'starred'];

export type FilterKey = 'status' | 'group' | 'is';

export type ParsedQuery = {
  mode: 'search' | 'actions'; // 'actions' when the box starts with '>'
  text: string; // what's left to rank, trimmed
  status: StatusKey[]; // OR within
  groups: string[]; // prefixes, lower case; OR within
  favorite: boolean;
  completing: FilterKey | null; // a bare key (or a half-typed value) being typed (AC-024)
  partial: string; // the half-typed value of the key being completed
  errors: { token: string; kind: FilterKey; value: string }[];
  hasFilters: boolean; // any filter, error or completion: the box is filtering
};

const KEY = /^(status|group|is):(.*)$/i;

// Split on spaces outside double quotes, so `group:"home media"` is one token.
function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of input) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && /\s/.test(ch)) {
      if (cur) tokens.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

const unquote = (s: string) => s.replace(/^"/, '').replace(/"$/, '');

export function parseQuery(input: string): ParsedQuery {
  const q: ParsedQuery = {
    mode: 'search',
    text: '',
    status: [],
    groups: [],
    favorite: false,
    completing: null,
    partial: '',
    errors: [],
    hasFilters: false,
  };
  // AC-023 — only a leading '>' switches mode; filters aren't read after it.
  if (input.startsWith('>')) {
    q.mode = 'actions';
    q.text = input.slice(1).trim();
    return q;
  }

  const tokens = tokenize(input);
  // A value is still being typed only when it is the last thing in the box.
  const open = !/\s$/.test(input);
  const text: string[] = [];
  tokens.forEach((token, i) => {
    const m = token.startsWith('"') ? null : KEY.exec(token);
    if (!m) {
      text.push(unquote(token));
      return;
    }
    const key = m[1].toLowerCase() as FilterKey;
    const value = unquote(m[2]).trim().toLowerCase();
    const typing = open && i === tokens.length - 1;
    if (value === '') {
      // §8 — a bare key with only spaces after it lists its values. One with
      // more words after it is not being typed: it is left out.
      if (i === tokens.length - 1) {
        q.completing = key;
        q.partial = '';
      }
      return;
    }
    if (key === 'group') {
      if (!q.groups.includes(value)) q.groups.push(value);
      return;
    }
    const words = key === 'status' ? Object.keys(STATUS_ALIASES) : FAVORITE_WORDS;
    // Own keys only: "status:constructor" is not a status (Object.prototype).
    if (key === 'status' && Object.hasOwn(STATUS_ALIASES, value)) {
      const s = STATUS_ALIASES[value];
      if (!q.status.includes(s)) q.status.push(s);
    } else if (key === 'is' && FAVORITE_WORDS.includes(value)) {
      q.favorite = true;
    } else if (typing && words.some((w) => w.startsWith(value))) {
      q.completing = key;
      q.partial = value;
    } else {
      q.errors.push({ token, kind: key, value });
    }
  });
  q.text = text.join(' ');
  q.hasFilters =
    q.status.length > 0 || q.groups.length > 0 || q.favorite || q.errors.length > 0 || q.completing !== null;
  return q;
}

// statusKeyOf: the filter word for a service's API status. A status this
// client doesn't know reads "unknown", like the tile.
export function statusKeyOf(status: string): StatusKey {
  const hit = STATUS_KEYS.find((k) => STATUS_API[k] === status);
  return hit ?? 'unknown';
}

// AC-024 — a picked value replaces the key (and any half-typed value) it
// completes, which is always the last thing in the box (parseQuery), with a
// space after it, so the next word can follow.
export function fillValue(query: string, insert: string): string {
  const key = insert.slice(0, insert.indexOf(':') + 1);
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const atEnd = new RegExp(`(^|\\s)${esc}("[^"]*"?|\\S*)\\s*$`, 'i');
  if (atEnd.test(query)) return query.replace(atEnd, `$1${insert} `);
  return `${query.trimEnd()} ${insert} `.trimStart();
}
