import type { ReactNode } from 'react';
import { Kbd, KbdGroup } from '@/components/local/kbd';
import { cn } from '@/lib/utils';
import type { TileTier } from '../grid/tileStatus';

// SPEC-design-system-v2-migration R10, SPEC-command-palette-actions AC-030 —
// the parts every palette row is made of, shared by the app and web rows (in
// the entry chunk) and the group, action and value rows (in the palette's
// lazy chunk). One shape: the selected row recolours as a whole (--accent
// with --accent-foreground on every part of it), and every row reserves the
// same slots (icon, words, secondary, status words, ⏎), so nothing moves when
// the selection does.

export const ROW = cn(
  'group/row flex min-h-11 cursor-default items-center gap-3 rounded-md px-2.5 py-1.5 text-sm text-popover-foreground no-underline outline-none max-sm:gap-2.5',
  'data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground',
);
const ON_SELECTED = 'group-data-[selected=true]/row:text-accent-foreground';
export const ROW_SECONDARY = cn('shrink-0 text-xs text-muted-foreground', ON_SELECTED);
export const ROW_ICON = 'grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground [&_svg]:size-4';

// The tile's tier colours (index.css .app-grid-tool-statusline), as tokens.
const TIER_TEXT: Record<TileTier, string> = {
  ok: 'text-success-text',
  slow: 'text-warning-text',
  down: 'text-danger-text',
  unknown: 'text-muted-foreground',
  none: 'text-muted-foreground',
};

export type RowProps = {
  id: string;
  rank: number;
  selected: boolean;
  onPointerMove: (e: React.PointerEvent) => void;
  onActivate: () => void;
};

export function EnterSlot({ selected, testId }: { selected: boolean; testId?: string }) {
  return (
    <span className="flex h-5 w-6 shrink-0 justify-end">
      {selected && (
        <KbdGroup data-testid={testId}>
          <Kbd>⏎</Kbd>
        </KbdGroup>
      )}
    </span>
  );
}

// D-7 — status words in the tier's colour, in a slot of one width in every
// row (wide enough for "?︎ Not monitored"), so a status change or an empty
// slot moves nothing. aria-hidden: the row's name carries the word.
export function StatusWords({
  text,
  tier,
  testId,
  status,
}: {
  text: ReactNode;
  tier: TileTier;
  testId?: string;
  status?: string;
}) {
  return (
    <span
      data-testid={testId}
      data-status={status}
      aria-hidden="true"
      className={cn(
        'w-28 shrink-0 truncate text-right text-xs font-semibold max-sm:w-[5.75rem]',
        TIER_TEXT[tier],
        ON_SELECTED,
      )}
    >
      {text}
    </span>
  );
}
