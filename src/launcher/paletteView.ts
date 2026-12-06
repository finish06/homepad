import type { Service } from '../api';
import { rankBy, rankServices } from '../lib/ranker';
import { countPhrase, groupBadge, type GroupBadge } from '../lib/statusBands';
import { parseQuery, STATUS_ALIASES, STATUS_KEYS, statusKeyOf, type ParsedQuery, type StatusKey } from './parseQuery';
import {
  appRow,
  makeView,
  plainView,
  quoted,
  type PaletteView,
  type Row,
  type Section,
  type WebSearch,
} from './basicView';
import type { PaletteAction } from './actions';

// SPEC-command-palette-actions §5.2, §6 — what the palette shows for a query:
// its sections of rows, the hint line, the live message and the honest
// no-results copy. Pure, so the whole table of cases is unit-testable; the
// component only draws it. In the palette's lazy chunk (AC-036).

// A group on the page (a box): the Favorites box first when it has apps, then
// the categories in page order, Uncategorized last.
export type PaletteGroup = { id: string; name: string; favorites: boolean; services: Service[] };

// The status words (D-7), as the tile says them.
export const STATUS_WORD: Record<StatusKey, string> = {
  down: 'Down',
  slow: 'Slow',
  online: 'Online',
  unmonitored: 'Not monitored',
  unknown: 'Unknown',
};

// The group header's badge glyphs (SPEC-design-system-v2-migration R5, U-2).
const BADGE_GLYPH: Record<GroupBadge['variant'], string> = { down: '✕︎', warn: '▲︎', ok: '✓︎', unknown: '?︎' };

export function groupStatus(g: PaletteGroup): { glyph: string; text: string; variant: GroupBadge['variant'] } | null {
  const b = groupBadge(g.services.map((s) => s.status));
  return b ? { glyph: BADGE_GLYPH[b.variant], text: b.text, variant: b.variant } : null;
}

// A box as the page draws it (paletteRows' readPageBoxes): its id (the
// category's, '' for Uncategorized), the name in its heading, and whether it
// is the Favorites box.
export type PageBox = { id: string; name: string; favorites: boolean };

// The groups Ctrl-K offers are the boxes on the page, in page order, with the
// names they show: what a rename, a reorder or "Show only these" left there
// is what a jump can reach (AC-016). Before the grid has drawn (no boxes),
// the groups come from the apps, in first-appearance order. Only groups with
// apps: a group row is for jumping to apps.
export function buildGroups(services: Service[], page: PageBox[] = []): PaletteGroup[] {
  const groups: PaletteGroup[] =
    page.length > 0
      ? page.map((b) => ({
          ...b,
          services: b.favorites ? services.filter((s) => s.favorite) : services.filter((s) => (s.categoryId ?? '') === b.id),
        }))
      : fromServices(services);
  return groups.filter((g) => g.services.length > 0);
}

function fromServices(services: Service[]): PaletteGroup[] {
  const byKey = new Map<string, PaletteGroup>();
  for (const s of services) {
    const name = s.categoryName ?? 'Uncategorized';
    const key = `${s.categoryId ?? ''}\n${name}`;
    if (!byKey.has(key)) byKey.set(key, { id: s.categoryId ?? '', name, favorites: false, services: [] });
    byKey.get(key)!.services.push(s);
  }
  const favorites = services.filter((s) => s.favorite);
  const fav: PaletteGroup[] = favorites.length ? [{ id: '__favorites__', name: 'Favorites', favorites: true, services: favorites }] : [];
  return [...fav, ...byKey.values()];
}

const joinOr = (words: string[]) =>
  words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;

// Category sections in page order, each listing its apps (the filtered list
// with no text, AC-020).
// An app whose box the page doesn't draw (under "Show only these", or before
// the grid has drawn) still lists, under its category's name after the
// page's groups, so the rows always match the count that is announced.
function underGroups(apps: Service[], groups: PaletteGroup[]): Section[] {
  const left = new Map(apps.map((s) => [s.id, s]));
  const sections: Section[] = [];
  for (const g of groups) {
    if (g.favorites) continue;
    const rows = g.services.filter((s) => left.delete(s.id)).map(appRow);
    if (rows.length) sections.push({ key: `g:${g.id}:${g.name}`, label: g.name, rows });
  }
  const byName = new Map<string, Service[]>();
  for (const s of left.values()) {
    const name = s.categoryName ?? 'Uncategorized';
    byName.set(name, [...(byName.get(name) ?? []), s]);
  }
  for (const [name, list] of byName) sections.push({ key: `c:${name}`, label: name, rows: list.map(appRow) });
  return sections;
}

// A group name as a filter value: quoted when it has a space (AC-018).
const valueName = (g: PaletteGroup) => (/\s/.test(g.name) ? `"${g.name}"` : g.name);

export type ViewInput = {
  query: string;
  services: Service[];
  groups: PaletteGroup[];
  actions: PaletteAction[]; // already this role's, available now
  actionLabel: (a: PaletteAction) => string;
  webSearch: WebSearch | null;
  loading: boolean;
};

export function buildView({ query, services, groups, actions, actionLabel: label, webSearch, loading }: ViewInput): PaletteView {
  const parsed = parseQuery(query);
  const actionRow = (a: PaletteAction): Row => ({ kind: 'action', key: `action:${a.id}`, action: a, label: label(a) });
  const rankActions = (text: string) =>
    rankBy(text, actions, (a) => [{ text: label(a), weight: 1 }, ...a.keywords.map((k) => ({ text: k, weight: 0.6 }))], label);

  // AC-023 — '>': this role's actions only.
  if (parsed.mode === 'actions') {
    const hint = 'Actions only. Delete > to search apps.';
    const list = parsed.text ? rankActions(parsed.text) : actions;
    if (list.length === 0) return makeView([], hint, { title: `No actions match ${quoted(parsed.text)}.`, line: null });
    return makeView([{ key: 'actions', label: 'Actions', rows: list.map(actionRow) }], hint);
  }

  // AC-024 — a key being completed lists its values.
  if (parsed.completing) return completions(parsed, services, groups);

  // AC-017–AC-022 — filters: apps only.
  if (parsed.hasFilters) return filtered(parsed, services, groups);

  // AC-006 — Apps, Groups, Actions, then the web row (AC-005); the empty box
  // is today's list, with no actions until you type (AC-026).
  return plainView(parsed.text, query, services, webSearch, loading, (text) => {
    const sections: Section[] = [];
    const gs = rankBy(text, groups, (g) => [{ text: g.name, weight: 1 }], (g) => g.name);
    if (gs.length) {
      sections.push({ key: 'groups', label: 'Groups', rows: gs.map((g): Row => ({ kind: 'group', key: `group:${g.id}:${g.name}`, group: g })) });
    }
    const as = rankActions(text);
    if (as.length) sections.push({ key: 'actions', label: 'Actions', rows: as.map(actionRow) });
    return sections;
  });
}

function completions(parsed: ParsedQuery, services: Service[], groups: PaletteGroup[]): PaletteView {
  if (parsed.completing === 'status') {
    // A half-typed value narrows the list to the values it can still become.
    const p = parsed.partial;
    const fits = (k: StatusKey) => Object.entries(STATUS_ALIASES).some(([word, key]) => key === k && word.startsWith(p));
    const rows = STATUS_KEYS.filter(fits).map(
      (k): Row => ({
        kind: 'value',
        key: `value:status:${k}`,
        insert: `status:${k}`,
        label: `status:${k}`,
        count: services.filter((s) => statusKeyOf(s.status) === k).length,
        status: k,
      }),
    );
    return makeView([{ key: 'values', label: 'Statuses', rows }], 'Pick a status, or keep typing it.');
  }
  if (parsed.completing === 'group') {
    const rows = groups.map(
      (g): Row => ({
        kind: 'value',
        key: `value:group:${g.id}:${g.name}`,
        insert: `group:${valueName(g).toLowerCase()}`,
        label: `group:${valueName(g)}`,
        count: g.services.length,
        group: g,
      }),
    );
    return makeView([{ key: 'values', label: 'Groups', rows }], 'Pick a group, or keep typing its name.');
  }
  const favorites = services.filter((s) => s.favorite).length;
  const rows: Row[] = [{ kind: 'value', key: 'value:is:favorite', insert: 'is:favorite', label: 'is:favorite', count: favorites }];
  return makeView([{ key: 'values', label: 'Filters', rows }], 'Pick a filter, or keep typing it.');
}

function filtered(parsed: ParsedQuery, services: Service[], groups: PaletteGroup[]): PaletteView {
  const byPrefix = (p: string) => groups.filter((g) => g.name.toLowerCase().startsWith(p));
  const err = parsed.errors[0];
  // AC-022 — a bad value: its own honest state, no other results.
  if (err?.kind === 'status') {
    return makeView([], `Unknown status ${quoted(err.value)}`, {
      title: `homepad doesn’t know the status ${quoted(err.value)}.`,
      line: 'Use down, slow, online, unmonitored or unknown.',
    });
  }
  if (err) {
    const what = quoted(`is:${err.value}`);
    return makeView([], `homepad doesn’t know ${what}.`, { title: `homepad doesn’t know ${what}.`, line: 'Use is:favorite.' });
  }
  const badGroup = parsed.groups.find((p) => byPrefix(p).length === 0);
  if (badGroup !== undefined) {
    return makeView([], `There’s no group ${quoted(badGroup)}.`, {
      title: `There’s no group called ${quoted(badGroup)}.`,
      line: 'Type group: to see your groups.',
    });
  }

  const matchedGroups = parsed.groups.flatMap(byPrefix);
  const wanted = new Set(parsed.status);
  const inGroups = new Set(matchedGroups.flatMap((g) => g.services.map((s) => s.id)));
  const apps = services.filter(
    (s) =>
      (wanted.size === 0 || wanted.has(statusKeyOf(s.status))) &&
      (matchedGroups.length === 0 || inGroups.has(s.id)) &&
      (!parsed.favorite || s.favorite),
  );
  const words = parsed.status.map((k) => STATUS_WORD[k]);
  const groupNames = [...new Set(matchedGroups.map((g) => g.name))];

  // AC-025 — "Showing: Down, Slow, in Media, favorites only".
  const bits: string[] = [];
  if (words.length) bits.push(words.join(', '));
  if (groupNames.length) bits.push(`${bits.length ? 'in' : 'apps in'} ${joinOr(groupNames)}`);
  if (parsed.favorite) bits.push('favorites only');
  const hint = `Showing: ${bits.join(', ')}`;

  const ranked = parsed.text ? rankServices(parsed.text, apps) : apps;
  if (ranked.length === 0) return makeView([], hint, filterEmpty(parsed, words, groupNames));
  // AC-020 — with text, one ranked list; without, under the group names.
  const sections = parsed.text ? [{ key: 'apps', label: 'Apps', rows: ranked.map(appRow) }] : underGroups(ranked, groups);
  // AC-003 — "2 apps are Down".
  const n = ranked.length;
  let live = countPhrase(n);
  if (words.length) live += ` ${n === 1 ? 'is' : 'are'} ${joinOr(words)}`;
  if (groupNames.length) live += ` in ${joinOr(groupNames)}`;
  if (parsed.favorite) live += ', favorites only';
  return makeView(sections, hint, null, live);
}

// §6.2 — the honest words for filters that leave nothing.
function filterEmpty(parsed: ParsedQuery, words: string[], groupNames: string[]): NonNullable<PaletteView['empty']> {
  if (parsed.text) {
    let who = words.length ? `No ${joinOr(words)} apps` : parsed.favorite && !groupNames.length ? 'No favourites' : 'No apps';
    if (groupNames.length) who += ` in ${joinOr(groupNames)}`;
    return { title: `${who} match ${quoted(parsed.text)}.`, line: null };
  }
  const statusOnly = parsed.groups.length === 0 && !parsed.favorite;
  const is = (...k: StatusKey[]) => parsed.status.length === k.length && k.every((x) => parsed.status.includes(x));
  if (statusOnly && is('down')) return { title: 'Nothing is down.', line: 'Every monitored app answered its last check.' };
  if (statusOnly && is('slow')) return { title: 'Nothing is slow.', line: null };
  if (statusOnly && is('down', 'slow')) return { title: 'Nothing is down or slow.', line: null };
  if (statusOnly) return { title: `No apps are ${joinOr(words.map((w) => w.toLowerCase()))}.`, line: null };
  if (parsed.favorite && parsed.status.length === 0 && parsed.groups.length === 0) {
    return { title: 'You have no favourites yet.', line: 'Use Arrange apps to star the apps you use most.' };
  }
  return { title: 'No apps match these filters.', line: null };
}
