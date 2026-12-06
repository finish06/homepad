import type { Service } from '../api';
import { rankServices } from '../lib/ranker';
import type { StatusKey } from './parseQuery';
import type { PaletteGroup } from './paletteView';
import type { PaletteAction } from './actions';

// SPEC-command-palette-actions §5.2 — the shape of what the palette shows, and
// the part of it that lives in the entry chunk: today's app search (the
// empty box, ranked apps, the web row). The rest — filters, groups, actions —
// is paletteView, in the palette's lazy chunk (AC-036); until that chunk is
// here (it is fetched when the page goes idle), the palette finds apps as it
// always has.

export type Row =
  | { kind: 'app'; key: string; service: Service }
  | { kind: 'group'; key: string; group: PaletteGroup }
  | { kind: 'action'; key: string; action: PaletteAction; label: string }
  | { kind: 'value'; key: string; insert: string; label: string; count: number; status?: StatusKey; group?: PaletteGroup }
  | { kind: 'web'; key: string; url: string; name: string; q: string };

export type Section = { key: string; label: string | null; rows: Row[] };

export type PaletteView = {
  sections: Section[];
  rows: Row[]; // every row in keyboard order
  hint: string;
  live: string;
  empty: { title: string; line: string | null } | null;
};

export type WebSearch = { name: string; url: string };

export const TIP = 'Tip: > for actions · status:down · group:media · is:favorite';

export const quoted = (s: string) => `“${s}”`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const appRow = (s: Service): Row => ({ kind: 'app', key: `app:${s.id}`, service: s });

// AC-003 — "7 results: 4 apps, 1 group, 2 actions", the split only when more
// than one kind is listed; the web row is "and a web search".
export function countMessage(rows: Row[]): string {
  const counts: [number, string][] = [
    [rows.filter((r) => r.kind === 'app').length, 'app'],
    [rows.filter((r) => r.kind === 'group').length, 'group'],
    [rows.filter((r) => r.kind === 'action').length, 'action'],
    [rows.filter((r) => r.kind === 'value').length, 'value'],
  ];
  const parts = counts.filter(([c]) => c > 0).map(([c, w]) => plural(c, w));
  const web = rows.some((r) => r.kind === 'web');
  const total = plural(rows.length, 'result');
  if (parts.length + (web ? 1 : 0) <= 1) return total;
  return `${total}: ${parts.join(', ')}${web ? ' and a web search' : ''}`;
}

export function makeView(sections: Section[], hint: string, empty: PaletteView['empty'] = null, live?: string): PaletteView {
  const rows = sections.flatMap((s) => s.rows);
  return { sections, rows, hint, empty, live: empty ? empty.title : (live ?? countMessage(rows)) };
}

// Today's empty box (AC-026): Favorites, then every app under its group name
// in first-appearance order (#86), a favourite not repeated.
export function emptyBox(services: Service[]): Section[] {
  const sections: Section[] = [];
  const favorites = services.filter((s) => s.favorite);
  if (favorites.length > 0) sections.push({ key: 'favorites', label: 'Favorites', rows: favorites.map(appRow) });
  const order: string[] = [];
  const by = new Map<string, Service[]>();
  for (const s of services) {
    if (s.favorite) continue;
    const cat = s.categoryName ?? 'Uncategorized';
    if (!by.has(cat)) {
      by.set(cat, []);
      order.push(cat);
    }
    by.get(cat)!.push(s);
  }
  for (const cat of order) sections.push({ key: `c:${cat}`, label: cat, rows: by.get(cat)!.map(appRow) });
  return sections;
}

// SPEC-status-widgets AC-030 — the web row, the query as typed, trimmed.
export function webRow(query: string, web: WebSearch): Row {
  const q = query.trim();
  return { kind: 'web', key: 'web', url: web.url.replace('{query}', encodeURIComponent(q)), name: web.name, q };
}

export const noMatch = (text: string) => ({
  title: `No apps, groups or actions match ${quoted(text)}.`,
  line: 'Try part of a name, a group, or > for actions.',
});

// The no-filter view (D-3): the empty box, or Apps, then whatever `more`
// adds for the text (the lazy chunk's Groups and Actions), then the web row.
// The ONE copy of this path, so it can't drift between "chunk loaded" and not.
export function plainView(
  text: string,
  query: string,
  services: Service[],
  webSearch: WebSearch | null,
  loading: boolean,
  more: (text: string) => Section[] = () => [],
): PaletteView {
  const hint = loading ? 'Loading apps…' : TIP;
  if (text === '') return makeView(emptyBox(services), hint); // AC-026
  const sections: Section[] = [];
  const apps = rankServices(text, services);
  if (apps.length) sections.push({ key: 'apps', label: 'Apps', rows: apps.map(appRow) });
  sections.push(...more(text));
  if (webSearch) sections.push({ key: 'web', label: null, rows: [webRow(query, webSearch)] });
  return sections.length ? makeView(sections, hint) : makeView([], hint, noMatch(text));
}

// Apps only, as today, until the palette's chunk is here.
export function basicView(query: string, services: Service[], webSearch: WebSearch | null, loading: boolean): PaletteView {
  return plainView(query.trim(), query, services, webSearch, loading);
}
