import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { safeHref } from '../lib/safeUrl';
import type { Service } from '../api';
import { iconSrc, initialBadge } from '../lib/icons';
import { XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty';
import { Kbd } from '@/components/local/kbd';
import { cn } from '@/lib/utils';
import Modal from '../ui/Modal';
import { useLauncher } from './launcher';
import type { LoadStatus } from '../services';
import { LoadRetryButton, LoadRetryLive, useServicesRetry } from '../app/ServicesLoadError';
import { useResolvedTheme } from '../theme/theme';
import { tileStatusParts } from '../grid/tileStatus';
import { basicView, countMessage, type Row, type WebSearch } from './basicView';
import { EnterSlot, ROW, ROW_SECONDARY, StatusWords, type RowProps } from './rowParts';
import { loadedPalette, loadPalette, type PaletteEngine } from './paletteLoader';
import type { AppActions, Role } from './actions';

export type { WebSearch } from './basicView';

// v8 §5–6, SPEC-command-palette-actions — the Ctrl-K palette. CLIENT-SIDE
// ONLY: it finds in the `services` array it is handed (the catalog's
// already-loaded list) and never fetches (§3, A12); an action runs through
// the callbacks App hands it (§5.2). Open-state and the global hotkey live in
// LauncherProvider (./launcher); this component owns the query, the selection
// and the in-dialog keys.
//
// AC-036 — what a query shows comes from the palette's lazy chunk
// (paletteEngine: filters, groups, actions and their rows), fetched when the
// page is idle or on the first open. Until it is here, Ctrl-K finds apps as it
// always has (basicView).

// A row's DOM id, referenced by aria-activedescendant (§8) and by Enter to
// activate the selected anchor.
const optionId = (id: string) => `launcher-option-${id}`;
const WEB_ID = 'launcher-option-web';
const rowId = (row: Row, i: number) =>
  row.kind === 'app' ? optionId(row.service.id) : row.kind === 'web' ? WEB_ID : `launcher-${row.kind}-${i}`;

export default function CommandLauncher({
  services,
  webSearch = null,
  role = 'member',
  actions: ctx = null,
  loadState = 'ready',
}: {
  services: Service[];
  // The admin's provider (GET /api/widgets/info), or null when web search is off
  // for this viewer. For a kid the server already applied the kid switch.
  webSearch?: WebSearch | null;
  role?: Role;
  // The callbacks the actions run through (§5.2); null offers no actions.
  actions?: AppActions | null;
  // #977 r4 — the provider's ONE load state. 'loading': the apps haven't
  // loaded yet (§6.1), the hint line says so. 'error': the first load failed,
  // so there is nothing to find and nothing is loading either: only a short
  // line says so, with the shared Retry (useServicesRetry) when the provider
  // has a reload to run.
  loadState?: LoadStatus;
}) {
  const loading = loadState === 'loading';
  const loadFailed = loadState === 'error';
  const { open, closeLauncher } = useLauncher();
  const theme = useResolvedTheme();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [engine, setEngine] = useState<PaletteEngine | null>(loadedPalette);
  // What an action said after the palette closed (a refresh outcome, a theme
  // that didn't save). Outside the dialog, so it outlives it.
  const [said, setSaid] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const loadRetry = useServicesRetry();
  const modalRef = useRef<HTMLDivElement>(null);

  // AC-036 — fetch the palette's chunk when the page is idle, or at once on open.
  useEffect(() => {
    if (engine) return;
    let live = true;
    const load = () =>
      void loadPalette().then(
        (m) => live && setEngine(m),
        () => {}, // apps-only until a later open retries
      );
    if (open) {
      load();
      return () => {
        live = false;
      };
    }
    const idle = 'requestIdleCallback' in window;
    const id = idle ? window.requestIdleCallback(load) : window.setTimeout(load, 1500);
    return () => {
      live = false;
      if (idle) window.cancelIdleCallback(id);
      else window.clearTimeout(id);
    };
  }, [engine, open]);

  // Reopen is always empty (D5): clear query + selection whenever the launcher
  // closes, so the next open starts blank. Nothing else is kept (AC-027).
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

  // The page's boxes, read as the palette opens (and once its chunk lands):
  // the groups it offers are the ones a jump can reach.
  const [pageBoxes, setPageBoxes] = useState<ReturnType<PaletteEngine['readPageBoxes']>>([]);
  useLayoutEffect(() => {
    if (open && engine) setPageBoxes(engine.readPageBoxes());
  }, [open, engine]);
  const groups = useMemo(() => (engine ? engine.buildGroups(services, pageBoxes) : []), [engine, services, pageBoxes]);
  // Rebuilt when the query or what it searches changes, not on a selection
  // move (an arrow key re-ranks nothing).
  const view = useMemo(
    () =>
      engine
        ? engine.buildView({
            query,
            services,
            groups,
            actions: ctx ? engine.actionsFor(ctx) : [],
            actionLabel: (a) => (ctx ? engine.actionLabel(a, ctx) : a.label),
            webSearch,
            loading,
          })
        : basicView(query, services, webSearch, loading),
    [engine, query, services, groups, ctx, webSearch, loading],
  );
  // #977 — while the first load has failed the app rows are unknown: they
  // give way to the "Couldn't load apps" line, and no "No apps … match" is
  // said over a list that isn't there. Actions and the web row still work.
  const sections = loadFailed
    ? view.sections.map((s) => ({ ...s, rows: s.rows.filter((r) => r.kind !== 'app') })).filter((s) => s.rows.length > 0)
    : view.sections;
  const rows = sections.flatMap((s) => s.rows);
  const total = rows.length;
  const hasResults = total > 0;
  const selectedIndex = hasResults ? Math.min(selected, total - 1) : -1;
  const activeId = selectedIndex >= 0 ? rowId(rows[selectedIndex], selectedIndex) : undefined;

  // Keep the selected row scrolled into view as the selection moves (§6.4).
  useEffect(() => {
    if (!open || !activeId) return;
    document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId, open]);

  // AC-033 — the box says what it finds.
  const placeholder =
    role === 'kid'
      ? 'Search your apps'
      : webSearch
        ? 'Search apps, groups, actions and the web'
        : 'Search apps, groups and actions';

  function onQueryChange(value: string) {
    setQuery(value);
    setSelected(0); // typing re-selects rank 0 (§6.4, AC-007)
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
    ).filter((el) => el.tabIndex >= 0);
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

  // D-11 — the palette closes first; then the action runs, and focus goes to
  // what it opened (or back where it was, which LauncherProvider restores).
  // An action that throws or rejects says so; it never escapes as an
  // uncaught timer error or an unhandled rejection.
  function afterClose(fn: () => void | Promise<string | void>) {
    closeLauncher();
    setSaid('');
    window.setTimeout(() => {
      new Promise<string | void>((resolve) => resolve(fn())).then(
        (words) => {
          if (words) setSaid(words);
        },
        () => setSaid('That didn’t work. Try again.'),
      );
    }, 0);
  }

  function activate(index: number) {
    const row = rows[index];
    if (!row) return; // no-op when there are no results (A11)
    if (row.kind === 'app' || row.kind === 'web') {
      // Activate the real <a target=_blank rel="noreferrer noopener"> so the
      // browser handles the new tab exactly like a tile (§6.5, D7), then close.
      document.getElementById(rowId(row, index))?.click();
      closeLauncher();
    } else if (!engine) {
      return; // non-link rows only come from the engine
    } else if (row.kind === 'value') {
      // AC-024 — fill the value in; the palette stays and the caret too.
      onQueryChange(engine.fillValue(query, row.insert));
      inputRef.current?.focus();
    } else if (row.kind === 'group') {
      const g = row.group;
      afterClose(() => engine.jumpToGroup(g));
    } else if (ctx) {
      const a = row.action;
      afterClose(() => a.run(ctx));
    }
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
        if (hasResults) setSelected((i) => (Math.min(i, total - 1) - 1 + total) % total);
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
        activate(selectedIndex);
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

  const announcer = (
    <div data-testid="launcher-announce" role="status" aria-live="polite" className="sr-only">
      {said}
    </div>
  );
  if (!open) return announcer;

  const now = Date.now();
  let index = -1;
  const drawRow = (row: Row) => {
    index += 1;
    const i = index;
    const props: RowProps = {
      id: rowId(row, i),
      rank: i,
      selected: i === selectedIndex,
      onPointerMove: (e) => onRowPointerMove(e, i),
      onActivate: () => activate(i),
    };
    if (row.kind === 'app') return <AppRow key={row.key} {...props} onClose={closeLauncher} service={row.service} theme={theme} now={now} />;
    if (row.kind === 'web') return <WebRow key={row.key} {...props} onClose={closeLauncher} url={row.url} name={row.name} q={row.q} />;
    if (!engine) return null;
    const scope = row.kind === 'action' && ctx ? engine.actionScope(row.action, ctx) : null;
    return <engine.ChoiceRow key={row.key} {...props} row={row} scope={scope} />;
  };

  // Scrim + Escape dismissal live in Modal (§4.3); Escape now closes from
  // anywhere in the dialog, not only while the search input holds focus.
  return (
    <>
      {announcer}
      <Modal onDismiss={closeLauncher} overlayClassName="launcher-overlay" overlayTestId="launcher-overlay">
        <div
          ref={modalRef}
          data-testid="launcher-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Quick launcher"
          // D-6 — one height while open, whatever it shows: results scroll
          // inside. A utility, so it beats .launcher-panel's max-height.
          className="launcher-panel h-[min(60vh,520px)]"
          onKeyDown={onModalKeyDown}
        >
          {/* §8, AC-003 — polite result-count announcement, visually hidden. */}
          <div data-testid="launcher-live" aria-live="polite" role="status" className="sr-only">
            {loadFailed ? `Couldn't load apps${rows.length ? `. ${countMessage(rows)}` : ''}` : view.live}
          </div>
          <div className="flex shrink-0 items-center gap-2.5 border-b border-border px-4 py-2">
            <SearchGlyph className="size-[18px] shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              data-testid="launcher-input"
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={placeholder}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="off"
              role="combobox"
              aria-expanded={hasResults}
              aria-controls={loadFailed && !hasResults ? undefined : 'launcher-results'}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              className="h-10 pointer-coarse:h-11 min-w-0 flex-1 bg-transparent text-base text-popover-foreground caret-primary outline-none placeholder:text-muted-foreground"
            />
            {/* Always in its place, hidden while the box is empty, so the
                field never changes width as you type (AC-031). */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="launcher-clear"
              aria-label="Clear search"
              aria-hidden={query === '' || undefined}
              tabIndex={query === '' ? -1 : undefined}
              onClick={() => {
                onQueryChange('');
                inputRef.current?.focus();
              }}
              className={cn('size-8 rounded-full text-muted-foreground', query === '' && 'invisible')}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </div>

          {/* D-4, D-5, AC-025 — the hint line: always one line, always here.
              aria-hidden: the live region carries the same news. */}
          <div
            data-testid="launcher-hint"
            aria-hidden="true"
            className="flex h-8 shrink-0 items-center border-b border-border px-4 text-xs text-muted-foreground"
          >
            <span className="min-w-0 truncate">{loadFailed ? '' : view.hint}</span>
          </div>
          {/* #977 r4 — no live region around the line: launcher-live says
              "Couldn't load apps", LoadRetryLive is the one region here (words
              only), and the Retry sits outside both. */}
          {loadFailed && (
            <div
              data-testid="launcher-load-error"
              className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-1 text-sm text-foreground"
            >
              <span>Couldn't load apps</span>
              <LoadRetryLive said={loadRetry.said} />
              {loadRetry.canRetry && (
                <LoadRetryButton retrying={loadRetry.retrying} onRetry={() => void loadRetry.retry()} />
              )}
            </div>
          )}

          {/* With nothing to list, the honest words stand in the listbox's
              place: an empty listbox is not a valid one (aria-required-children). */}
          {loadFailed && !hasResults ? null : !loadFailed && view.empty ? (
            <Empty data-testid="launcher-no-results" className="min-h-0 flex-1 justify-center gap-1 p-6 md:p-7">
              <EmptyTitle className="text-sm leading-5">{view.empty.title}</EmptyTitle>
              {view.empty.line && <EmptyDescription className="text-xs">{view.empty.line}</EmptyDescription>}
            </Empty>
          ) : (
            <div
              id="launcher-results"
              data-testid="launcher-results"
              role="listbox"
              aria-label="Results"
              className="min-h-0 flex-1 overflow-y-auto p-1.5"
            >
              {sections.map((section) =>
                section.label === null ? (
                  section.rows.map(drawRow)
                ) : (
                  <div key={section.key} role="group" aria-label={section.label}>
                    <div className="px-2.5 pt-2.5 pb-1 text-xs font-medium text-muted-foreground" aria-hidden="true">
                      {section.label}
                    </div>
                    {section.rows.map(drawRow)}
                  </div>
                ),
              )}
            </div>
          )}

          {/* #127 — hidden on phones; R10 — and on any coarse pointer, where
              there is no keyboard to press them on. AC-032 — "> actions". */}
          <div
            className="hidden shrink-0 sm:flex pointer-coarse:hidden items-center justify-center gap-4 border-t border-border px-4 py-2 text-xs text-muted-foreground"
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
            {ctx && (
              <span className="inline-flex items-center gap-1.5">
                <Kbd>&gt;</Kbd>
                actions
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <Kbd>Esc</Kbd>
              to close
            </span>
          </div>
        </div>
      </Modal>
    </>
  );
}

function AppRow({ id, rank, selected, onPointerMove, onClose, service, theme, now }: Omit<RowProps, 'onActivate'> & { onClose: () => void; service: Service; theme: 'light' | 'dark'; now: number }) {
  const category = service.categoryName ?? 'Uncategorized';
  const parts = tileStatusParts(service, now);
  return (
    <a
      id={id}
      data-testid="launcher-result"
      data-service-id={service.id}
      data-rank={rank}
      data-selected={selected ? 'true' : 'false'}
      role="option"
      aria-selected={selected}
      // AC-008 — "{name}, {group}, {status word}".
      aria-label={`${service.name}, ${category}, ${parts.word}`}
      href={safeHref(service.url)}
      target="_blank"
      rel="noreferrer noopener"
      onPointerMove={onPointerMove}
      // A click opens the new tab (the browser's default) and closes the
      // palette, as Enter does.
      onClick={onClose}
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
      {/* The phone drops the group name for room (UX §4); the name keeps it. */}
      <span data-testid="launcher-result-category" className={cn(ROW_SECONDARY, 'max-sm:hidden')}>
        {category}
      </span>
      {/* D-7 — the tile's symbol and word in the tier's colour, then the detail. */}
      <StatusWords
        testId="launcher-result-status"
        status={service.status}
        tier={parts.tier}
        text={`${parts.glyph} ${parts.word}${parts.detail ? ` · ${parts.detail}` : ''}`}
      />
      <EnterSlot selected={selected} testId="launcher-enter-hint" />
    </a>
  );
}

function WebRow({ id, rank, selected, onPointerMove, onClose, url, name, q }: Omit<RowProps, 'onActivate'> & { onClose: () => void; url: string; name: string; q: string }) {
  return (
    <a
      id={id}
      data-testid="launcher-web-row"
      data-rank={rank}
      data-selected={selected ? 'true' : 'false'}
      role="option"
      aria-selected={selected}
      href={safeHref(url)}
      target="_blank"
      rel="noreferrer noopener"
      onPointerMove={onPointerMove}
      // A click opens the new tab (the browser's default) and closes the
      // palette, as Enter does.
      onClick={onClose}
      className={ROW}
    >
      <SearchGlyph className="size-7 shrink-0 rounded-md bg-muted p-1.5 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate font-medium">Search the web for “{q}”</span>
      <span className={ROW_SECONDARY}>{name} ↗</span>
      <EnterSlot selected={selected} />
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
