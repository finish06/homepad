import { useEffect, useRef, useState } from 'react';
import { safeHref } from '../lib/safeUrl';
import type { Service } from '../api';
import { iconSrc, initialBadge } from '../lib/icons';
import { rankServices } from '../lib/ranker';
import { XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty';
import { Kbd, KbdGroup } from '@/components/local/kbd';
import { cn } from '@/lib/utils';
import Modal from '../ui/Modal';
import { useLauncher } from './launcher';
import { useResolvedTheme } from '../theme/theme';
import { statusDotClass } from '../alerts/alerts';

// v8 §5–6 — the command launcher dialog. CLIENT-SIDE ONLY: it filters the
// `services` array it is handed (the catalog's already-loaded list) and never
// fetches (§3, A12). Open-state + the global hotkey live in LauncherProvider
// (./launcher); this component owns the query, selection and in-dialog keys.

// A row's DOM id, referenced by aria-activedescendant (§8) and by Enter to
// activate the selected anchor.
const optionId = (id: string) => `launcher-option-${id}`;

// OQ3 — per-row status dot, the alert history's dot (statusDotClass): v2
// status fills, DOWN a diamond and DEGRADED a rounded square, NOT_MONITORED a
// dashed rim. The colour is never the only signal: an sr-only "status …" text
// rides along.

// SPEC-design-system-v2-migration R10 — a result row. One shape: the selected
// row recolours as a whole (the registry menu's highlight, --accent with
// --accent-foreground on every part of it), and the ⏎ key sits in a slot every
// row reserves, so nothing moves when the selection does.
const ROW = cn(
  'group/row flex min-h-11 items-center gap-3 rounded-md px-2.5 py-1.5 text-sm text-popover-foreground no-underline outline-none',
  'data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground',
);
const ROW_SECONDARY = 'shrink-0 text-xs text-muted-foreground group-data-[selected=true]/row:text-accent-foreground';

function EnterSlot({ selected, testId }: { selected: boolean; testId?: string }) {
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

type Section = { label: string | null; items: Service[] };

// Group services into one labelled section per category, in first-appearance
// order (so the order tracks the user's own dashboard layout), with a missing
// categoryName bucketed under "Uncategorized" (#86).
function groupByCategory(services: Service[]): Section[] {
  const order: string[] = [];
  const groups = new Map<string, Service[]>();
  for (const s of services) {
    const cat = s.categoryName ?? 'Uncategorized';
    if (!groups.has(cat)) {
      groups.set(cat, []);
      order.push(cat);
    }
    groups.get(cat)!.push(s);
  }
  return order.map((cat) => ({ label: cat, items: groups.get(cat)! }));
}

// Build the visible sections from the query. Empty query → Favorites pinned on
// top, then the remaining services grouped by category (§7/D1, #86 — browse
// mode browses by category instead of one flat list; favorites not repeated).
// Non-empty → a single ranked, unlabelled section (empty when nothing matches →
// the no-results state) so search stays a flat best-match list.
function buildSections(query: string, services: Service[]): Section[] {
  if (query.trim() === '') {
    const favorites = services.filter((s) => s.favorite);
    const rest = services.filter((s) => !s.favorite);
    const sections: Section[] = [];
    if (favorites.length > 0) sections.push({ label: 'Favorites', items: favorites });
    sections.push(...groupByCategory(rest));
    return sections;
  }
  const ranked = rankServices(query, services);
  return ranked.length > 0 ? [{ label: null, items: ranked }] : [];
}

// SPEC-status-widgets AC-030 — the web search row's DOM id (aria-activedescendant).
const WEB_ID = 'launcher-option-web';

export type WebSearch = { name: string; url: string };

export default function CommandLauncher({
  services,
  webSearch = null,
}: {
  services: Service[];
  // The admin's provider (GET /api/widgets/info), or null when web search is off
  // for this viewer. For a kid the server already applied the kid switch.
  webSearch?: WebSearch | null;
}) {
  const { open, closeLauncher } = useLauncher();
  const theme = useResolvedTheme();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  // Reopen is always empty (D5): clear query + selection whenever the launcher
  // closes, so the next open starts blank.
  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelected(0);
    }
  }, [open]);

  // Auto-focus the input on open (§5.3) and lock body scroll while open (§5.1).
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const sections = buildSections(query, services);
  const flat = sections.flatMap((s) => s.items);
  // AC-030 — with a query, the web row is the last row, after the app matches;
  // with none of those it is the only row, so it starts selected.
  const q = query.trim();
  const web = webSearch && q !== '' ? webSearch : null;
  const total = flat.length + (web ? 1 : 0);
  const hasResults = total > 0;
  const selectedIndex = hasResults ? Math.min(selected, total - 1) : -1;
  const idAt = (i: number) => (i === flat.length ? WEB_ID : optionId(flat[i].id));
  const activeId = selectedIndex >= 0 ? idAt(selectedIndex) : undefined;
  const noMatches = q !== '' && !hasResults;
  // §8 — the result count, announced politely to screen readers on every query
  // change (and "no services match" for the empty state).
  const liveMessage = noMatches
    ? `No services match ${q}.`
    : `${total} result${total === 1 ? '' : 's'}`;

  // Keep the selected row scrolled into view as the selection moves (§6.4).
  useEffect(() => {
    if (!open || selectedIndex < 0) return;
    document.getElementById(idAt(selectedIndex))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIndex, open]);

  if (!open) return null;

  function onQueryChange(value: string) {
    setQuery(value);
    setSelected(0); // typing re-selects rank 0 (§6.4)
  }

  // §8 focus trap — Tab/Shift+Tab cycle only within the dialog; focus can never
  // reach the page behind the scrim. The input keeps focus during normal use
  // (combobox pattern); this only fires when the user actually tabs.
  function onModalKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab' || !modalRef.current) return;
    const focusables = Array.from(
      modalRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    const inside = modalRef.current.contains(active);
    if (e.shiftKey && (active === first || !inside)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !inside)) {
      e.preventDefault();
      first.focus();
    }
  }

  function activateSelected() {
    if (selectedIndex < 0) return; // no-op when there are no results (A11)
    // Activate the real <a target=_blank rel="noreferrer noopener"> so the
    // browser handles the new tab exactly like a tile (§6.5, D7), then close.
    document.getElementById(idAt(selectedIndex))?.click();
    closeLauncher();
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        closeLauncher();
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (hasResults) setSelected((i) => (Math.min(i, total - 1) + 1) % total);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (hasResults)
          setSelected((i) => (Math.min(i, total - 1) - 1 + total) % total);
        break;
      case 'Home':
        if (hasResults) {
          e.preventDefault();
          setSelected(0);
        }
        break;
      case 'End':
        if (hasResults) {
          e.preventDefault();
          setSelected(total - 1);
        }
        break;
      case 'Enter':
        e.preventDefault();
        activateSelected();
        break;
    }
  }

  // The highlight follows a moving pointer, as in the registry menus, so the
  // row under the cursor and the keyboard's row are never two different rows.
  // Only a real move counts: a row scrolled under a still cursor stays put.
  function onRowPointerMove(e: React.PointerEvent, index: number) {
    if (e.movementX === 0 && e.movementY === 0) return;
    if (index !== selectedIndex) setSelected(index);
  }

  // Running index across the flattened, visible result order so each row carries
  // its global 0-based data-rank (test ordering hook, §5.5).
  let globalIndex = -1;

  // Scrim + Escape dismissal live in Modal (§4.3); Escape now closes from
  // anywhere in the dialog, not only while the search input holds focus.
  return (
    <Modal onDismiss={closeLauncher} overlayClassName="launcher-overlay" overlayTestId="launcher-overlay">
      <div
        ref={modalRef}
        data-testid="launcher-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Quick launcher"
        className="launcher-panel"
        onKeyDown={onModalKeyDown}
      >
        {/* §8 — polite result-count announcement, visually hidden. */}
        <div data-testid="launcher-live" aria-live="polite" role="status" className="sr-only">
          {liveMessage}
        </div>
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-2">
          <SearchGlyph className="size-[18px] shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            data-testid="launcher-input"
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder={webSearch ? 'Search apps and the web' : 'Search services…'}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            role="combobox"
            aria-expanded={hasResults}
            aria-controls="launcher-results"
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            className="h-10 pointer-coarse:h-11 min-w-0 flex-1 bg-transparent text-base text-popover-foreground caret-primary outline-none placeholder:text-muted-foreground"
          />
          {query !== '' && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="launcher-clear"
              aria-label="Clear search"
              onClick={() => {
                onQueryChange('');
                inputRef.current?.focus();
              }}
              className="size-8 rounded-full text-muted-foreground"
            >
              <XIcon aria-hidden="true" />
            </Button>
          )}
        </div>

        <div
          ref={resultsRef}
          id="launcher-results"
          data-testid="launcher-results"
          role="listbox"
          aria-label="Services"
          className="overflow-y-auto p-1.5"
        >
          {noMatches ? (
            <Empty data-testid="launcher-no-results" className="gap-1 p-6 md:p-7">
              <EmptyTitle className="text-sm leading-5">No services match “{query.trim()}”.</EmptyTitle>
              <EmptyDescription className="text-xs">Try a name, category, or keyword.</EmptyDescription>
            </Empty>
          ) : (
            sections.map((section) => (
              <div key={section.label ?? '__ranked__'} role="group" aria-label={section.label ?? undefined}>
                {section.label && (
                  <div className="px-2.5 pt-2.5 pb-1 text-xs font-medium text-muted-foreground" aria-hidden="true">
                    {section.label}
                  </div>
                )}
                {section.items.map((s) => {
                  globalIndex += 1;
                  const rank = globalIndex;
                  return (
                    <ResultRow
                      key={s.id}
                      service={s}
                      theme={theme}
                      rank={rank}
                      selected={rank === selectedIndex}
                      onPointerMove={(e) => onRowPointerMove(e, rank)}
                    />
                  );
                })}
              </div>
            ))
          )}
          {web && (
            <a
              id={WEB_ID}
              data-testid="launcher-web-row"
              data-selected={selectedIndex === flat.length ? 'true' : 'false'}
              role="option"
              aria-selected={selectedIndex === flat.length}
              href={safeHref(web.url.replace('{query}', encodeURIComponent(q)))}
              target="_blank"
              rel="noreferrer noopener"
              onPointerMove={(e) => onRowPointerMove(e, flat.length)}
              className={ROW}
            >
              <SearchGlyph className="size-7 shrink-0 rounded-md bg-muted p-1.5 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate font-medium">Search the web for “{q}”</span>
              <span className={ROW_SECONDARY}>{web.name} ↗</span>
              <EnterSlot selected={selectedIndex === flat.length} />
            </a>
          )}
        </div>

        {/* #127 — hidden on phones; R10 — and on any coarse pointer, where
            there is no keyboard to press them on. */}
        <div
          className="hidden sm:flex pointer-coarse:hidden items-center justify-center gap-4 border-t border-border px-4 py-2 text-xs text-muted-foreground"
          data-testid="launcher-footer"
          aria-hidden="true"
        >
          <span className="inline-flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            to move
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Kbd>⏎</Kbd>
            to open
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Kbd>Esc</Kbd>
            to close
          </span>
        </div>
      </div>
    </Modal>
  );
}

function ResultRow({
  service,
  theme,
  rank,
  selected,
  onPointerMove,
}: {
  service: Service;
  theme: 'light' | 'dark';
  rank: number;
  selected: boolean;
  onPointerMove: (e: React.PointerEvent) => void;
}) {
  const category = service.categoryName ?? 'Uncategorized';
  return (
    <a
      id={optionId(service.id)}
      data-testid="launcher-result"
      data-service-id={service.id}
      data-rank={rank}
      data-selected={selected ? 'true' : 'false'}
      role="option"
      aria-selected={selected}
      href={safeHref(service.url)}
      target="_blank"
      rel="noreferrer noopener"
      onPointerMove={onPointerMove}
      className={ROW}
    >
      <img
        data-testid="launcher-result-icon"
        src={iconSrc(service, theme, 0)}
        alt=""
        onError={(e) => {
          const img = e.currentTarget;
          img.onerror = null;
          img.src = initialBadge(service.name);
        }}
        className="size-7 shrink-0 rounded-md bg-muted object-contain p-1"
      />
      <span data-testid="launcher-result-name" className="min-w-0 flex-1 truncate font-medium">
        {service.name}
      </span>
      <span data-testid="launcher-result-category" className={ROW_SECONDARY}>
        {category}
      </span>
      <span
        data-testid="launcher-result-status"
        data-status={service.status}
        aria-hidden="true"
        className={statusDotClass(service.status)}
      />
      {/* §8 — fold status into the option's accessible name (name, category,
          status …) without relying on the colour of the dot above. */}
      <span className="sr-only">status {service.status.toLowerCase()}</span>
      <EnterSlot selected={selected} testId="launcher-enter-hint" />
    </a>
  );
}

function SearchGlyph({ className }: { className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={className}>
      <path
        d="M9 3a6 6 0 104.47 10.03l3.25 3.24a1 1 0 001.41-1.41l-3.24-3.25A6 6 0 009 3zm0 2a4 4 0 110 8 4 4 0 010-8z"
        fill="currentColor"
      />
    </svg>
  );
}
