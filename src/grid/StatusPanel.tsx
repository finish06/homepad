import { useEffect, useRef, useState } from 'react';
import type { Service } from '../api';
import { buttonVariants } from '@/components/ui/button';
import { StatusMeter } from '@/components/local/status-meter';
import { CloseIcon } from '@/components/local/icons';
import { StatusPopover, StatusPopoverClose, useIsSheet, type StatusPopoverCloseReason } from '@/components/local/status-popover';
import { iconSrc, initialBadge } from '../lib/icons';
import { safeHref } from '../lib/safeUrl';
import { cn } from '@/lib/utils';
import { buildPanelModel, updatedLine, type PanelRole } from './statusPanelModel';
import './status-panel.css';

// SPEC-tile-status-history §4.2 — the status panel for one app: the status now
// with its detail, 24h / 7d / 30d uptime, the latest response time and the
// last check, the last 20 checks as a strip and as a list, Open app, and when
// homepad last heard from the API. A lazy chunk (D-11): AppGrid prefetches it
// once the grid has painted, and only for the people who get it (Q2: not kids).
//
// It draws from the Service already in memory and updates in place on each
// poll (D-3, AC-012). Every section has a fixed size (§6.3), so a status
// change while it is open moves nothing (AC-031). Nothing in it animates, and
// it has no live region (D-9, D-10): toasts already announce changes.

export type StatusPanelProps = {
  service: Service;
  role: PanelRole;
  degradedMs: number;
  // The tile's status button: the popover's anchor and where focus returns.
  anchor: HTMLElement;
  popupId: string;
  // The popover lines up with this edge of the status (see StatusPopover).
  edge?: 'start' | 'end';
  // The services context's lastUpdatedAt (null before the first load).
  lastUpdatedAt: number | null;
  theme?: 'light' | 'dark';
  onOpenIframe: (service: Service) => void;
  onClose: () => void;
};

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// The first tabbable element after `from` in document order, outside `skip`.
function nextTabbable(from: HTMLElement, skip: HTMLElement | null): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) => !skip?.contains(el) && el.tabIndex >= 0 && (typeof el.checkVisibility === 'function' ? el.checkVisibility() : true),
  );
  return all.find((el) => from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) ?? null;
}

export default function StatusPanel({
  service,
  role,
  degradedMs,
  anchor,
  popupId,
  edge = 'start',
  lastUpdatedAt,
  theme = 'light',
  onOpenIframe,
  onClose,
}: StatusPanelProps) {
  const sheet = useIsSheet();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const closed = useRef(false);
  // "1 min ago" and the stale line count on without a poll.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  // AC-027 — the popover follows its tile as the page scrolls (the fixed
  // positioner tracks the anchor); once the tile has left the view, it closes.
  useEffect(() => {
    if (sheet || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => {
      if (e && !e.isIntersecting) close('scrolled');
    });
    io.observe(anchor);
    return () => io.disconnect();
    // close is stable enough: it reads refs and props at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, sheet]);

  // AC-024 — focus returns to the status that opened the panel; a press
  // outside on something focusable keeps the focus it took. Tabbing out
  // moves on (AC-025), and the app's own overlay takes focus for Open app.
  function close(reason: StatusPopoverCloseReason | 'open' | 'tab-forward' | 'scrolled') {
    if (closed.current) return;
    closed.current = true;
    if (reason === 'escape' || reason === 'other') anchor.focus({ preventScroll: true });
    // Scrolled away: if focus was in the panel, keep the keyboard's place on
    // the status (without scrolling back to it).
    else if (reason === 'scrolled' && popupRef.current?.contains(document.activeElement)) anchor.focus({ preventScroll: true });
    else if (reason === 'outside' || reason === 'open') {
      const popup = popupRef.current;
      setTimeout(() => {
        const a = document.activeElement;
        if (!a || a === document.body || (popup && popup.contains(a)) || !a.isConnected) anchor.focus({ preventScroll: true });
      }, 0);
    }
    onClose();
  }

  const m = buildPanelModel(service, { nowMs: now, degradedMs, role });
  const updated = updatedLine(lastUpdatedAt, now);
  const action = service.clickAction ?? 'new_tab';

  // AC-025 — on the popover, Tab past the last control (or Shift+Tab before
  // the first) leaves it, so it never traps keyboard users. The sheet is
  // modal: Base UI keeps focus inside.
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (sheet || e.key !== 'Tab') return;
    const popup = popupRef.current;
    if (!popup) return;
    const inside = [...popup.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => el.tabIndex >= 0);
    const active = document.activeElement as HTMLElement | null;
    if (!e.shiftKey && active === inside[inside.length - 1]) {
      e.preventDefault();
      const next = nextTabbable(anchor, popup);
      close('tab-forward');
      next?.focus();
    } else if (e.shiftKey && (active === inside[0] || active === titleRef.current)) {
      e.preventDefault();
      close('other');
    }
  }

  const statusSection = (
    <div className="status-panel-status" data-section="status" data-tier={m.tier} data-empty={m.empty ?? undefined}>
      <p className="status-panel-word" data-testid="status-panel-word">
        <span aria-hidden="true">{`${m.glyph} `}</span>
        {m.word}
      </p>
      {m.empty ? (
        <div className="status-panel-empty">
          <p data-testid="status-panel-detail">{m.detail}</p>
          {m.hint && <p className="status-panel-hint">{m.hint}</p>}
        </div>
      ) : (
        <p className="status-panel-detail" data-testid="status-panel-detail">
          {m.detail ?? ''}
        </p>
      )}
    </div>
  );

  return (
    <StatusPopover
      anchor={anchor}
      edge={edge}
      sheet={sheet}
      popupId={popupId}
      label={`${service.name} status`}
      initialFocus={titleRef}
      onClose={close}
      className="status-panel"
    >
      <div ref={popupRef} className="status-panel-frame" data-testid="status-panel" data-status={service.status} onKeyDown={onKeyDown}>
        <div className="status-panel-header" data-section="header">
          <span className="status-panel-icon" aria-hidden="true">
            <img
              src={iconSrc(service, theme, 0)}
              alt=""
              data-fallback={initialBadge(service.name)}
              onError={(e) => {
                const img = e.currentTarget;
                const fb = img.dataset.fallback;
                if (fb && img.src !== fb) img.src = fb;
              }}
            />
          </span>
          <h2 ref={titleRef} tabIndex={-1} className="status-panel-title" title={service.name}>
            {service.name}
          </h2>
          <StatusPopoverClose
            aria-label="Close"
            data-slot="button"
            data-testid="status-panel-close"
            className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'status-panel-close active:translate-y-0')}
          >
            <CloseIcon />
          </StatusPopoverClose>
        </div>
        <div className="status-panel-body">
          {statusSection}
          {m.showHistory && !m.empty && (
            <>
              {/* AC-010 — "—" for a window Gatus didn't answer; each cell's name
                  says "no data yet" instead of a dash. */}
              <ul className="status-panel-uptime" data-section="uptime" data-testid="status-panel-uptime" aria-label="Uptime">
                {m.windows.map((w) => (
                  <li key={w.key} className="status-panel-cell" aria-label={w.spoken}>
                    <span className="status-panel-k">{w.label}</span>
                    <span className="status-panel-v">{w.value ?? '—'}</span>
                  </li>
                ))}
              </ul>
              <dl className="status-panel-meta" data-section="meta">
                <div>
                  <dt>Response time</dt>
                  <dd>{m.responseTime ?? '—'}</dd>
                </div>
                <div>
                  <dt>Last check</dt>
                  <dd>
                    {m.lastCheck ? (
                      <>
                        {m.lastCheck.time} <small>{m.lastCheck.ago}</small>
                      </>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
              </dl>
            </>
          )}
          {m.showHistory && (
            <>
              <div className="status-panel-strip" data-section="strip">
                <p className="status-panel-caption">
                  <span>{m.caption}</span>
                  {m.range && <span aria-hidden="true">{m.range}</span>}
                </p>
                <StatusMeter variant="history" label="Checks" ariaLabel={m.stripLabel} cells={m.stripCells} className="status-panel-meter h-4" />
              </div>
              <div
                className="status-panel-list"
                data-section="list"
                role="region"
                aria-label={m.caption}
                // AC-011 — the keyboard can scroll it (arrows, Page Up/Down).
                tabIndex={0}
              >
                <ul aria-label={m.caption}>
                  {m.checks.map((c, i) => (
                    <li key={i} className="status-panel-row" data-result={c.result} aria-label={c.label}>
                      <span className="status-panel-time">{c.time}</span>
                      <span className="status-panel-result">
                        <span aria-hidden="true">{`${c.glyph} `}</span>
                        {c.word}
                      </span>
                      <span className="status-panel-ms">{c.ms}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
        <div className="status-panel-footer" data-section="footer">
          <a
            href={safeHref(service.url)}
            data-slot="button"
            data-testid="status-panel-open"
            className={cn(buttonVariants({ variant: 'default' }), 'status-panel-open active:translate-y-0')}
            {...(action === 'new_tab' ? { target: '_blank', rel: 'noreferrer noopener' } : {})}
            onClick={(e) => {
              if (action === 'iframe') {
                e.preventDefault();
                onOpenIframe(service);
              }
              close('open');
            }}
          >
            Open app <span aria-hidden="true">↗</span>
          </a>
        </div>
        <p className="status-panel-updated" data-section="updated" data-testid="status-panel-updated" data-stale={updated?.stale || undefined}>
          {updated?.text ?? ''}
        </p>
      </div>
    </StatusPopover>
  );
}
