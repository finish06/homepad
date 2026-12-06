// v8 §6 — the launcher's pure fuzzy-match + rank core. CLIENT-SIDE ONLY: this
// takes the Service[] the catalog already loaded and returns the matching
// services in deterministic ranked order. No DOM, no network — so A6/A7 are
// unit-tested in isolation (specs/v8-command-launcher.md §11).

import type { Service } from '../api';

// Per-field weights (§6.2). A service is scored against three fields and takes
// its STRONGEST field hit; the field's weight sets the primary rank tier.
const FIELD_WEIGHT = { name: 1.0, category: 0.6, description: 0.4 } as const;

// A field match: whether the query is a fuzzy subsequence of the field, plus a
// 0..1 quality so prefix > contiguous > scattered, earlier position > later.
type FieldMatch = { matched: boolean; quality: number };

// quality bands keep the ordering clean and total:
//   exact  = 1.0
//   prefix = 0.9
//   contiguous (mid-string) = 0.7..0.8  (earlier start → higher)
//   scattered subsequence   = <0.6      (more compact + earlier → higher)
function matchField(query: string, text: string): FieldMatch {
  const t = text.toLowerCase();
  if (query.length === 0 || t.length === 0) return { matched: false, quality: 0 };

  if (t === query) return { matched: true, quality: 1 };
  if (t.startsWith(query)) return { matched: true, quality: 0.9 };

  const idx = t.indexOf(query);
  if (idx >= 0) {
    // Contiguous but not a prefix: 0.8 down toward 0.7 as the match starts later.
    return { matched: true, quality: 0.8 - (idx / t.length) * 0.1 };
  }

  const sub = subsequence(query, t);
  if (!sub.matched) return { matched: false, quality: 0 };
  // Scattered: reward compactness (few gaps) and an earlier first hit, capped
  // below the contiguous band so a real substring always wins.
  const span = sub.lastIndex - sub.firstIndex + 1;
  const compactness = query.length / span; // (0,1]
  const earliness = 1 - sub.firstIndex / t.length; // [0,1)
  return { matched: true, quality: 0.5 * compactness + 0.1 * earliness };
}

// Greedy in-order subsequence scan, tracking the first/last matched positions so
// the caller can score compactness and earliness.
function subsequence(query: string, text: string): {
  matched: boolean;
  firstIndex: number;
  lastIndex: number;
} {
  let qi = 0;
  let firstIndex = -1;
  let lastIndex = -1;
  for (let ti = 0; ti < text.length && qi < query.length; ti++) {
    if (text[ti] === query[qi]) {
      if (firstIndex < 0) firstIndex = ti;
      lastIndex = ti;
      qi++;
    }
  }
  return { matched: qi === query.length, firstIndex, lastIndex };
}

// SPEC-command-palette-actions §5.2 — the generic core: score each of an
// item's fields on its own, keep the strongest (highest-weight) field that
// matched, and order by field weight → in-field quality → `tie` → name. The
// palette ranks groups and actions with it; rankServices below is the same
// core with the service fields and the favourite tie-break.
export type RankField = { text: string; weight: number };

type Hit<T> = { item: T; weight: number; quality: number };

export function rankBy<T>(
  query: string,
  items: T[],
  fields: (item: T) => RankField[],
  name: (item: T) => string,
  tie: (a: T, b: T) => number = () => 0,
): T[] {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return [];

  const hits: Hit<T>[] = [];
  for (const item of items) {
    let best: Hit<T> | null = null;
    for (const f of fields(item)) {
      const m = matchField(q, f.text.toLowerCase());
      if (!m.matched) continue;
      if (!best || f.weight > best.weight || (f.weight === best.weight && m.quality > best.quality)) {
        best = { item, weight: f.weight, quality: m.quality };
      }
    }
    if (best) hits.push(best);
  }

  hits.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight; // 1. field weight
    if (b.quality !== a.quality) return b.quality - a.quality; // 2. match quality
    const t = tie(a.item, b.item);
    if (t !== 0) return t; // 3. the caller's tie-break
    return name(a.item).localeCompare(name(b.item)); // 4. alphabetical
  });

  return hits.map((h) => h.item);
}

// rankServices filters the catalog to fuzzy matches and orders them
// deterministically (§6.3): field weight → in-field quality → favorite →
// alphabetical by name. Fields are name 1.0, category 0.6, description 0.4
// (§6.2), and a service takes its strongest field. An empty/whitespace query
// returns [] — the empty-query default list (Favorites → All, §7) is the
// component's concern, not the ranker's.
export function rankServices(query: string, services: Service[]): Service[] {
  return rankBy(
    query,
    services,
    (s) => [
      { text: s.name ?? '', weight: FIELD_WEIGHT.name },
      { text: s.categoryName ?? '', weight: FIELD_WEIGHT.category },
      { text: s.description ?? '', weight: FIELD_WEIGHT.description },
    ],
    (s) => s.name,
    (a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0), // favorites break ties ahead
  );
}
