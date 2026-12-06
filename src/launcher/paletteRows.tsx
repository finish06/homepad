import type { ComponentType, ReactNode } from 'react';
import { HashIcon, ListFilterIcon, StarIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TileTier } from '../grid/tileStatus';
import { countPhrase } from '../lib/statusBands';
import { EnterSlot, ROW, ROW_ICON, ROW_SECONDARY, StatusWords, type RowProps } from './rowParts';
import { groupStatus, STATUS_WORD, type PageBox, type PaletteGroup } from './paletteView';
import type { StatusKey } from './parseQuery';
import type { Row } from './basicView';

// SPEC-command-palette-actions AC-001, AC-012, AC-015 — the rows that are not
// links: groups, actions and filter values, each a <div role="option"> with
// the same slots as an app row. In the palette's lazy chunk (AC-036).

const BADGE_TIER: Record<string, TileTier> = { ok: 'ok', warn: 'slow', down: 'down', unknown: 'unknown' };
const STATUS_TIER: Record<StatusKey, TileTier> = { online: 'ok', slow: 'slow', down: 'down', unmonitored: 'unknown', unknown: 'none' };
const TIER_GLYPH: Record<TileTier, string> = { ok: '✓︎', slow: '▲︎', down: '✕︎', unknown: '?︎', none: '?︎' };

// mousedown keeps focus (and the caret) in the field; a click activates.
function DivRow({
  id,
  rank,
  selected,
  onPointerMove,
  onActivate,
  testId,
  name,
  icon: Icon,
  label,
  mono = false,
  secondary,
  status,
}: RowProps & {
  testId: string;
  name: string;
  icon: ComponentType;
  label: string;
  mono?: boolean;
  secondary: ReactNode;
  status: { text: string; tier: TileTier } | null;
}) {
  return (
    <div
      id={id}
      data-testid={testId}
      data-rank={rank}
      data-selected={selected ? 'true' : 'false'}
      role="option"
      aria-selected={selected}
      aria-label={name}
      onPointerMove={onPointerMove}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onActivate}
      className={ROW}
    >
      <span className={ROW_ICON} aria-hidden="true">
        <Icon />
      </span>
      <span data-testid="launcher-row-label" className={cn('min-w-0 flex-1 truncate font-medium', mono && 'font-mono text-[13px]')}>
        {label}
      </span>
      {/* AC-012 — a scope word or a count: plain text, never a badge. */}
      {secondary && <span className={ROW_SECONDARY}>{secondary}</span>}
      <StatusWords text={status?.text ?? null} tier={status?.tier ?? 'none'} />
      <EnterSlot selected={selected} />
    </div>
  );
}

const groupWords = (g: PaletteGroup) => {
  const gs = groupStatus(g);
  return gs ? { text: `${gs.glyph} ${gs.text}`, plain: gs.text, tier: BADGE_TIER[gs.variant] } : null;
};

// One renderer per kind of non-link row, with the shared slots.
export function ChoiceRow({ row, scope, ...props }: RowProps & { row: Exclude<Row, { kind: 'app' | 'web' }>; scope: string | null }) {
  switch (row.kind) {
    case 'group': {
      // AC-015 — "{group}", "{N} apps" and the group header's status words.
      const g = row.group;
      const count = countPhrase(g.services.length);
      const words = groupWords(g);
      return (
        <DivRow
          {...props}
          testId="launcher-group-row"
          name={[g.name, count, words?.plain].filter(Boolean).join(', ')}
          icon={g.favorites ? StarIcon : HashIcon}
          label={g.name}
          secondary={count}
          status={words}
        />
      );
    }
    case 'action': {
      const Icon = row.action.icon;
      return (
        <DivRow
          {...props}
          testId="launcher-action-row"
          name={scope ? `${row.label}, ${scope}` : row.label}
          icon={Icon}
          label={row.label}
          secondary={scope}
          status={null}
        />
      );
    }
    case 'value': {
      const tier = row.status ? STATUS_TIER[row.status] : null;
      const words = row.status ? { text: `${TIER_GLYPH[tier!]} ${STATUS_WORD[row.status]}`, tier: tier! } : row.group ? groupWords(row.group) : null;
      const count = countPhrase(row.count);
      return (
        <DivRow
          {...props}
          testId="launcher-value-row"
          name={`${row.label}, ${count}`}
          icon={row.group?.favorites ? StarIcon : row.group ? HashIcon : ListFilterIcon}
          label={row.label}
          mono
          secondary={count}
          status={words}
        />
      );
    }
  }
}

// The boxes the page draws now, in page order, with the names their headings
// show (AppGrid: the Favorites box's heading, then each box's data-box-id and
// heading). Read when the palette opens, so a rename, a reorder or "Show only
// these" is what Ctrl-K offers. The skeleton's boxes have neither hook.
const FAVORITES_TITLE = '[data-testid="favorites-box-title"]';
const BOX_TITLE = '[data-testid="box-title"]';

export function readPageBoxes(): PageBox[] {
  const boxes: PageBox[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(`${FAVORITES_TITLE}, [data-box-id] ${BOX_TITLE}`)) {
    const name = (el.getAttribute('title') ?? el.textContent ?? '').trim();
    if (el.matches(FAVORITES_TITLE)) boxes.push({ id: '__favorites__', name: name || 'Favorites', favorites: true });
    else boxes.push({ id: el.closest<HTMLElement>('[data-box-id]')!.dataset.boxId ?? '', name, favorites: false });
  }
  return boxes;
}

// AC-016 — jump to a group: scroll its heading into view and focus it. A
// folded group stays folded; nothing is saved and nothing is fetched.
export function jumpToGroup(group: PaletteGroup) {
  const heading = group.favorites
    ? document.querySelector<HTMLElement>(FAVORITES_TITLE)
    : Array.from(document.querySelectorAll<HTMLElement>('[data-box-id]'))
        .find((el) => el.dataset.boxId === group.id)
        ?.querySelector<HTMLElement>(BOX_TITLE);
  if (!heading) return;
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  heading.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
  heading.focus({ preventScroll: true });
}
