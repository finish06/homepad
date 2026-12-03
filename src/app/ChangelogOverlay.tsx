import { useEffect, useRef, useState } from 'react';
import { XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import changelog from '../changelog.json';

// v15 — changelog overlay. Modeled on fleet-feed's Option B+ design: a two-panel
// dialog (version list + change detail) with a fixed chip gutter so every
// description starts at the same x regardless of chip length. Data is a static
// JSON import — no backend call. App.tsx lazy-loads this module, so the JSON
// ships in this async chunk, never in the entry (tests/infra/bundle-budget).
// SPEC-design-system-v2-migration R10 — the registry `dialog` (full screen
// below 640px) and `badge`, on v2 tokens only; changelog.css is gone.

export type ChangeType = 'feature' | 'enhancement' | 'bug-fix' | 'security';
export interface Change {
  type: string;
  text: string;
}
export interface Version {
  version: string;
  date: string;
  changes: Change[];
}
export interface Changelog {
  pending: Change[];
  versions: Version[];
}

// §2 chip colours, now the v2 status families: each type is its family's
// subtle tint, 1px rim and -subtle-foreground text (≥4.5:1 in both themes).
// The word is always the chip's text, so the colour is never the only cue.
// Any unknown type falls back to a neutral chip, so an entry never crashes or
// hides.
const CHIP: Record<string, string> = {
  feature: 'border-success-border bg-success-subtle text-success-subtle-foreground',
  enhancement: 'border-info-border bg-info-subtle text-info-subtle-foreground',
  'bug-fix': 'border-warning-border bg-warning-subtle text-warning-subtle-foreground',
  security: 'border-danger-border bg-danger-subtle text-danger-subtle-foreground',
};
const NEUTRAL_CHIP = 'border-border bg-secondary text-secondary-foreground';

export function chipClass(type: string): string {
  return CHIP[type] ?? NEUTRAL_CHIP;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Format an ISO 'YYYY-MM-DD' as 'Jun 23, 2026' without going through Date() —
// avoids the UTC-midnight-to-local off-by-one-day shift.
function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function Chip({ type }: { type: Change['type'] }) {
  return (
    <Badge variant="outline" data-type={type in CHIP ? type : 'unknown'} className={cn('h-5 max-w-full truncate px-2 font-medium', chipClass(type))}>
      {type}
    </Badge>
  );
}

function ChangeRows({ changes }: { changes: Change[] }) {
  return (
    <>
      {changes.map((c, i) => (
        // B+ grid — a 104px chip gutter, right-aligned, so every description
        // starts at the same x.
        <div className="grid grid-cols-[6.5rem_1fr] items-baseline gap-2 py-1" key={i}>
          <span className="flex justify-end">
            <Chip type={c.type} />
          </span>
          <span className="text-sm leading-5 text-popover-foreground">{c.text}</span>
        </div>
      ))}
    </>
  );
}

// One shape per control: the selected version recolours as a whole (--primary,
// like a checked segment) and keeps its weight, so nothing moves.
const VERSION_BTN = cn(
  'shrink-0 cursor-pointer rounded-md px-2.5 py-1.5 pointer-coarse:min-h-11 text-left text-sm whitespace-nowrap text-foreground hover:bg-accent hover:text-accent-foreground',
  'aria-[current=true]:bg-primary aria-[current=true]:font-medium aria-[current=true]:text-primary-foreground',
);

export default function ChangelogOverlay({
  open,
  onClose,
  data = changelog as Changelog,
}: {
  open: boolean;
  onClose: () => void;
  data?: Changelog;
}) {
  // null = the "Pending next release" bucket; otherwise the selected version str.
  // Default per AC-012: pending when it has entries, else the version matching
  // the running build, else the newest release. App mounts this component only
  // while the overlay is open, so the initializer re-runs on each open and
  // re-opening lands on the default, not the last selection.
  const defaultSelection = (): string | null => {
    if (data.pending.length >= 1) return null;
    const match = data.versions.find((v) => v.version === __APP_VERSION__);
    return (match ?? data.versions[0])?.version ?? null;
  };
  const [selected, setSelected] = useState<string | null>(defaultSelection);
  const closeRef = useRef<HTMLButtonElement>(null);
  // AC-009 — focus returns to the trigger (the footer button): whatever held
  // focus when the overlay first rendered. Base UI owns the trap, the scroll
  // lock, Escape and the outside press.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    if (!open) return;
    return () => opener?.focus?.();
  }, [open, opener]);

  if (!open) return null;

  const activeVersion = selected === null ? null : data.versions.find((v) => v.version === selected);

  // App unmounts this component on close; the open=false path (renders null,
  // focus restored on the prop change) is kept for a caller that leaves it
  // mounted.
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        data-testid="changelog-overlay"
        initialFocus={closeRef}
        finalFocus={false}
        showCloseButton={false}
        aria-modal="true"
        aria-label="Changelog"
        className={cn(
          // phone: the whole screen, panels stacked
          'flex h-dvh max-h-dvh w-full max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0',
          // 640px and up: the centred two-panel dialog
          'sm:h-auto sm:max-h-[clamp(400px,85vh,680px)] sm:w-[min(720px,calc(100vw-2rem))] sm:max-w-none sm:rounded-xl sm:border',
        )}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border py-2 pr-2 pl-4">
          <DialogTitle className="text-base leading-6">Changelog</DialogTitle>
          <Button
            ref={closeRef}
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close changelog"
            className="text-muted-foreground"
            onClick={onClose}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-border p-2.5 sm:w-46 sm:flex-col sm:overflow-x-visible sm:overflow-y-auto sm:border-r sm:border-b-0"
            aria-label="Versions"
          >
            <button
              type="button"
              className={VERSION_BTN}
              aria-current={selected === null ? 'true' : undefined}
              onClick={() => setSelected(null)}
            >
              Pending next release
            </button>
            {data.versions.map((v) => (
              <button
                key={v.version}
                type="button"
                className={VERSION_BTN}
                aria-current={selected === v.version ? 'true' : undefined}
                onClick={() => setSelected(v.version)}
              >
                v{v.version}
              </button>
            ))}
          </nav>

          <section className="min-w-0 flex-1 overflow-y-auto p-4">
            {selected === null ? (
              data.pending.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing queued yet.</p>
              ) : (
                <ChangeRows changes={data.pending} />
              )
            ) : activeVersion ? (
              <>
                <div className="mb-2.5 flex items-baseline gap-2.5 border-b border-border pb-2">
                  <span className="text-base font-semibold text-link">v{activeVersion.version}</span>
                  <span className="text-xs text-muted-foreground">{formatDate(activeVersion.date)}</span>
                </div>
                <ChangeRows changes={activeVersion.changes} />
              </>
            ) : null}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
