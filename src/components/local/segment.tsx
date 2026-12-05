import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group';
import { Radio as RadioPrimitive } from '@base-ui/react/radio';
import { cn } from '@/lib/utils';

// SPEC-design-system-v2-migration §5 — a local stand-in for the registry's v2.1
// segment, menu variant (DS spec AC-SG05, SG06, SG09; design-system #20).
// Inside a `dropdown-menu` a segment is not a radiogroup of radios (role=menu
// may only own menu items): it is a row of `menuitemradio` items in a Base UI
// Menu.RadioGroup. The menu keeps its own keyboard (Up/Down walk every item,
// Enter/Space select) and stays open on select. Items set aria-posinset /
// aria-setsize, so a screen reader says "Light, 2 of 3".
//
// One shape per control (spec §3.1): the selected item's whole box is the
// --primary fill with --primary-foreground text at 600, on a --muted track;
// nothing else lights up inside it. No movement: every item reserves its bold
// width (an invisible bold copy in the same grid cell), so the row never
// re-lays out when the selection moves. 36px on a fine pointer (`h-9`: a
// height, not a min-height, so theme-base's coarse floor, a min-height, can
// still lift each role=menuitemradio to 44px on touch).

// The label and its invisible bold copy share one cell and one class list, so
// they can't drift apart: one line, centred, at least 40px wide. With the
// item's side padding that makes the smallest item 64px in Segment (px-3)
// and 56px in MenuSegment (px-2).
//
// Items never shrink below their label plus padding (min-w-fit; the flex
// default, min-width: auto, squeezed the padding to ~5px, #884). When a row of
// items can't fit (a 320px phone, 200% zoom), the group wraps (flex-wrap):
// the items flow onto a second row, each row filling the width, and nothing
// is cut (#883). Selecting still moves nothing: every item reserves its bold
// width either way.
const LABEL = 'col-start-1 row-start-1 min-w-10 text-center whitespace-nowrap';

export type SegmentOption<V extends string> = { value: V; label: string; testId?: string };

export function MenuSegment<V extends string>({
  label,
  value,
  options,
  onValueChange,
  className,
}: {
  label: string;
  value: V;
  options: SegmentOption<V>[];
  onValueChange: (next: V) => void;
  className?: string;
}) {
  return (
    <MenuPrimitive.RadioGroup
      data-slot="segment"
      data-variant="menu"
      aria-label={label}
      value={value}
      onValueChange={(v) => onValueChange(v as V)}
      className={cn('flex w-full flex-wrap items-stretch gap-1 rounded-lg bg-muted p-1', className)}
    >
      {options.map((o, i) => (
        <MenuPrimitive.RadioItem
          key={o.value}
          value={o.value}
          closeOnClick={false}
          label={o.label}
          data-slot="segment-item"
          data-testid={o.testId}
          aria-posinset={i + 1}
          aria-setsize={options.length}
          className={cn(
            'grid h-9 min-w-fit flex-1 cursor-pointer place-items-center rounded-md px-2 text-sm font-medium text-muted-foreground outline-none select-none',
            'data-highlighted:bg-accent data-highlighted:text-accent-foreground',
            'data-checked:bg-primary data-checked:font-semibold data-checked:text-primary-foreground',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          )}
        >
          <span className={LABEL}>{o.label}</span>
          <span aria-hidden="true" className={cn(LABEL, 'invisible font-semibold')}>
            {o.label}
          </span>
        </MenuPrimitive.RadioItem>
      ))}
    </MenuPrimitive.RadioGroup>
  );
}

// The non-menu variant (DS spec AC-SG01–SG08): a named radiogroup of radios on
// Base UI RadioGroup + Radio. One Tab stop; the arrows move focus AND select,
// and wrap at either end; each radio says its place (aria-posinset /
// aria-setsize). The same one-shape rule as MenuSegment: the selected radio's
// whole box is --primary with --primary-foreground at 600 on a --muted track,
// and every item reserves its bold width, so selecting moves nothing. `h-9` is
// a height, so theme-base's coarse floor (a min-height on role=radio) lifts
// each radio to 44px on touch.
export function Segment<V extends string>({
  label,
  value,
  options,
  onValueChange,
  className,
  testId,
  disabled,
  'aria-labelledby': labelledBy,
  'aria-describedby': describedBy,
}: {
  // The group's name: `label`, or the id of a visible label.
  label?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  value: V;
  options: SegmentOption<V>[];
  onValueChange: (next: V) => void;
  className?: string;
  testId?: string;
  disabled?: boolean;
}) {
  return (
    <RadioGroupPrimitive
      data-slot="segment"
      data-testid={testId}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      value={value}
      onValueChange={(v) => onValueChange(v as V)}
      className={cn('inline-flex max-w-full flex-wrap items-stretch gap-1 rounded-lg bg-muted p-1', className)}
    >
      {options.map((o, i) => (
        <RadioPrimitive.Root
          key={o.value}
          value={o.value}
          data-slot="segment-item"
          data-testid={o.testId}
          aria-label={o.label}
          aria-posinset={i + 1}
          aria-setsize={options.length}
          // Enter picks the focused option, as homepad's segmented buttons
          // did; a Base UI radio only takes Space (#876 review).
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || disabled) return;
            e.preventDefault();
            if (o.value !== value) onValueChange(o.value);
          }}
          className={cn(
            // min-w-fit and the wrap: see LABEL above.
            'grid h-9 min-w-fit flex-1 cursor-pointer place-items-center rounded-md px-3 text-sm font-medium text-muted-foreground select-none',
            'transition-colors duration-(--duration-fast) ease-(--ease-standard)',
            'hover:bg-accent hover:text-accent-foreground',
            'data-checked:bg-primary data-checked:font-semibold data-checked:text-primary-foreground',
            'data-disabled:cursor-not-allowed data-disabled:hover:bg-transparent',
          )}
        >
          <span className={LABEL}>{o.label}</span>
          <span aria-hidden="true" className={cn(LABEL, 'invisible font-semibold')}>
            {o.label}
          </span>
        </RadioPrimitive.Root>
      ))}
    </RadioGroupPrimitive>
  );
}
