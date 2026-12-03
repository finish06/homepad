import { useId, type ReactNode } from 'react';
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group';
import { Radio as RadioPrimitive } from '@base-ui/react/radio';
import { cn } from '@/lib/utils';

// SPEC-design-system-v2-migration §5 — a local radio group on v2 tokens, until
// the registry ships `radio-group` (design-system §2.7.4, #20). Shaped by the DS
// spec's ACs so it can be swapped for the registry item unchanged:
//   AC-RG01 Base UI RadioGroup + Radio, vertical; AC-SG02 a named radiogroup of
//   radios with aria-checked; AC-SG03 one Tab stop, arrows move AND select,
//   wrapping; AC-SG04 explicit aria-posinset / aria-setsize; AC-RG03 each item
//   has a label and an optional description, which become its accessible name
//   and description.
// Caleb's control rule (spec §3.1): the whole row is the control and the hit
// area (≥44px tall on every pointer). Selected recolours the whole row, fill,
// rim and text: --primary with --primary-foreground (DS AC-SG05's selected
// pair, 4.5:1; the fill is ≥3:1 on the card and popover it sits on, as --ring
// is). The rim keeps its 1px width and the weight never changes, so selecting
// moves and resizes nothing (AC-D02, AC-D03). The circle is the radio's own
// glyph, drawn in a fixed 16px slot. (A --primary rim on the --accent hover
// fill measured 2.76:1 in dark, under 1.4.11's 3:1, so the fill carries it.)

export type RadioOption<V extends string> = { value: V; label: ReactNode; description?: ReactNode; testId?: string };

export function RadioGroup<V extends string>({
  value,
  onValueChange,
  options,
  'aria-labelledby': labelledBy,
  'aria-label': label,
  className,
  name,
}: {
  value: V;
  onValueChange: (value: V) => void;
  options: RadioOption<V>[];
  'aria-labelledby'?: string;
  'aria-label'?: string;
  className?: string;
  name?: string;
}) {
  const base = useId();
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      value={value}
      onValueChange={(v) => onValueChange(v as V)}
      aria-labelledby={labelledBy}
      aria-label={label}
      name={name}
      className={cn('flex flex-col gap-2', className)}
    >
      {options.map((o, i) => {
        const titleId = `${base}-${i}-label`;
        const descId = o.description ? `${base}-${i}-desc` : undefined;
        return (
          <RadioPrimitive.Root
            key={o.value}
            value={o.value}
            data-slot="radio-group-item"
            data-testid={o.testId}
            aria-labelledby={titleId}
            aria-describedby={descId}
            aria-posinset={i + 1}
            aria-setsize={options.length}
            className={cn(
              'group/radio flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-lg border border-border bg-card px-3 py-3 text-left',
              'transition-[background-color,box-shadow] duration-(--duration-fast) ease-(--ease-standard)',
              'hover:bg-accent data-[checked]:border-primary data-[checked]:bg-primary data-[checked]:text-primary-foreground',
              'data-disabled:cursor-not-allowed data-disabled:text-muted-foreground',
            )}
          >
            {/* The dot centres in the title's 20px line box (no off-grid nudge, AC-R6). */}
            <span aria-hidden="true" className="flex h-5 shrink-0 items-center">
              <span className="flex size-4 items-center justify-center rounded-full border border-input bg-card group-data-[checked]/radio:border-primary-foreground group-data-[checked]/radio:bg-primary-foreground">
                <RadioPrimitive.Indicator className="size-2 rounded-full bg-primary" />
              </span>
            </span>
            <span className="flex min-w-0 flex-col gap-1">
              <span id={titleId} className="text-sm leading-5 font-semibold text-foreground group-data-[checked]/radio:text-primary-foreground">
                {o.label}
              </span>
              {o.description && (
                <span id={descId} className="text-sm leading-5 text-muted-foreground group-data-[checked]/radio:text-primary-foreground">
                  {o.description}
                </span>
              )}
            </span>
          </RadioPrimitive.Root>
        );
      })}
    </RadioGroupPrimitive>
  );
}
