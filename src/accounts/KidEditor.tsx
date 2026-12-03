import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  categories as fetchCategories,
  createKid,
  deleteKid,
  kidServices,
  kidSessions,
  revokeKidSession,
  services as fetchServices,
  setKidServices,
  updateKid,
  type Account,
  type Category,
  type KidDevice,
  type Result,
  type Service,
} from '../api';
import { iconSrc } from '../lib/icons';
import { useResolvedTheme } from '../theme/theme';
import type { AccentId } from '../theme/accent';
import { avatarColorId } from '../lib/avatarColor';
import Modal from '../ui/Modal';
import { accountLimitMessage, isAccountLimit } from '../lib/accountLimit';
import { trapTab } from '../ui/trapTab';
import { describeDevice, formatAgo, formatDay, possessive } from './device';
import SignInHereConfirm from './SignInHereConfirm';
import { CheckIcon, ChevronRightIcon, MinusIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { IDENTITY_DOT, IDENTITY_LABEL } from '@/components/local/avatar';
import { Reserve } from '@/components/local/reserve';
import { cn } from '@/lib/utils';
import { BODY, ERROR, FOOT, HEAD, LABEL, NOTE, OVERLAY, PANEL, TITLE, WARN } from './layers';

// SPEC-kid-accounts UX §3 (TASK-403) — the kid editor, for both "Add a kid" and
// "Edit". Name and color; the app checklist grouped by the catalog's sections,
// with a tri-state "select all" per section, search, and the running "N of M";
// the devices list with Sign out (edit only); "Sign in this device as …" (§4);
// delete with a confirm; and the dirty-form discard confirm.
//
// Copy follows UX §6: "kid", and "apps Maya can see" — hiding, not blocking.

const MAX_NAME = 40; // characters, matching the server's rune count

// UX §3 — six swatches. Since SPEC-design-system-v2-migration R3 each id paints
// its identity hue (hp-identity.css), so "yellow" and "red" are lime and plum
// now, not status colours; the picker keeps UX §3's six, and the server still
// accepts all eight, so a kid already set to one of the other two keeps it
// (see colorChoices). The ids are storage keys; what a person sees and hears
// is the label (ACCENTS), which names the hue.
const SWATCHES: AccentId[] = ['blue', 'teal', 'green', 'orange', 'pink', 'purple'];

type Section = { key: string; name: string; apps: Service[] };
type Load = 'loading' | 'ready' | 'error';
type Strip = 'discard' | 'delete' | null;

// Catalog order: categories by sortIndex, apps in the order the catalog lists
// them, empty sections dropped, Uncategorized last (as on the dashboard).
function buildSections(cats: Category[], svcs: Service[]): Section[] {
  const known = new Set(cats.map((c) => c.id));
  const byCat = new Map<string, Service[]>();
  const uncategorized: Service[] = [];
  for (const s of svcs) {
    if (s.categoryId && known.has(s.categoryId)) {
      byCat.set(s.categoryId, [...(byCat.get(s.categoryId) ?? []), s]);
    } else {
      uncategorized.push(s);
    }
  }
  const out: Section[] = [...cats]
    .sort((a, b) => a.sortIndex - b.sortIndex)
    .map((c) => ({ key: c.id, name: c.name, apps: byCat.get(c.id) ?? [] }))
    .filter((s) => s.apps.length > 0);
  if (uncategorized.length > 0) out.push({ key: '__uncategorized__', name: 'Uncategorized', apps: uncategorized });
  return out;
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

export default function KidEditor({
  kid,
  onClose,
  onSaved,
  onDeleted,
}: {
  // Absent → "Add a kid".
  kid?: Account;
  onClose: () => void;
  // Every successful write reports the account as it now stands, so the list
  // can update in place (create appends, anything else replaces).
  onSaved: (account: Account) => void;
  onDeleted: (id: string) => void;
}) {
  const theme = useResolvedTheme();
  const uid = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  // The kid as saved. null until an "Add a kid" has been created — after that
  // the editor IS an edit (title, devices, delete, sign-in-here all appear).
  const [saved, setSaved] = useState<Account | null>(kid ?? null);
  const [baseName, setBaseName] = useState(kid?.name ?? '');
  const [baseColor, setBaseColor] = useState<string>(kid ? avatarColorId(kid.avatarColor) : 'blue');
  const [name, setName] = useState(kid?.name ?? '');
  const [color, setColor] = useState<string>(baseColor);

  const [catalog, setCatalog] = useState<{ services: Service[]; sections: Section[] } | null>(null);
  const [allowState, setAllowState] = useState<Load>('loading');
  const [baseIds, setBaseIds] = useState<Set<string>>(new Set());
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');

  const [devices, setDevices] = useState<KidDevice[]>([]);
  const [devState, setDevState] = useState<Load>('loading');
  const [deviceError, setDeviceError] = useState<string | null>(null);

  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [strip, setStrip] = useState<Strip>(null);
  const [signInOpen, setSignInOpen] = useState(false);

  // The catalog, and (editing) the kid's allow-list, load together so the
  // checklist first renders with the right boxes ticked and the right sections
  // open. A failed allow-list read must never look like "no apps": the editor
  // then refuses to save, so it cannot overwrite the real list with an empty one.
  const kidAtOpen = kid?.id;
  useEffect(() => {
    let live = true;
    const allow = kidAtOpen
      ? kidServices(kidAtOpen).then(
          (list) => ({ ok: true as const, list }),
          () => ({ ok: false as const, list: [] as string[] }),
        )
      : Promise.resolve({ ok: true as const, list: [] as string[] });
    Promise.all([fetchServices(), fetchCategories(), allow])
      .then(([svcs, cats, a]) => {
        if (!live) return;
        const sections = buildSections(cats, svcs);
        setCatalog({ services: svcs, sections });
        if (!a.ok) {
          setAllowState('error');
          return;
        }
        const set = new Set(a.list);
        setBaseIds(set);
        setIds(new Set(set));
        // UX §3 — sections with a ticked app start open; the rest collapsed.
        setExpanded(new Set(sections.filter((s) => s.apps.some((x) => set.has(x.id))).map((s) => s.key)));
        setAllowState('ready');
      })
      .catch(() => {
        if (live) setAllowState('error');
      });
    return () => {
      live = false;
    };
  }, [kidAtOpen]);

  // Devices: only once the kid exists (edit, or right after a create).
  const savedId = saved?.id;
  useEffect(() => {
    if (!savedId) return;
    let live = true;
    setDevState('loading');
    kidSessions(savedId)
      .then((d) => {
        if (!live) return;
        setDevices(d);
        setDevState('ready');
      })
      .catch(() => {
        if (live) setDevState('error');
      });
    return () => {
      live = false;
    };
  }, [savedId]);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    if (strip === 'discard') keepRef.current?.focus();
  }, [strip]);

  const trimmed = name.trim();
  const who = trimmed || (saved ? baseName : 'this kid');
  const title = saved ? baseName : 'Add a kid';
  const total = catalog?.services.length ?? 0;
  const tickedInCatalog = useMemo(
    () => (catalog ? catalog.services.filter((s) => ids.has(s.id)).map((s) => s.id) : []),
    [catalog, ids],
  );
  const dirty = trimmed !== baseName || color !== baseColor || !sameSet(ids, baseIds);
  const loaded = catalog !== null && allowState === 'ready';
  const canSave = loaded && dirty && !busy;

  // Search filters the chips and force-opens any section with a match, without
  // touching what the admin had opened by hand.
  const q = query.trim().toLowerCase();
  const visible = (catalog?.sections ?? [])
    .map((s) => ({ section: s, apps: q ? s.apps.filter((a) => a.name.toLowerCase().includes(q)) : s.apps }))
    .filter((v) => v.apps.length > 0);

  function toggleApp(id: string) {
    setIds((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSection(s: Section) {
    const all = s.apps.every((a) => ids.has(a.id));
    setIds((cur) => {
      const next = new Set(cur);
      for (const a of s.apps) {
        if (all) next.delete(a.id);
        else next.add(a.id);
      }
      return next;
    });
  }

  function toggleExpanded(key: string) {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function attemptClose() {
    if (dirty) {
      setStrip('discard');
      return;
    }
    onClose();
  }

  // A name write failed: a 409 or 400 is about the name, so it shows under the
  // field (UX §3); anything else is a general error.
  function nameFailure(r: Result) {
    // SPEC-household-basics AC-031 — at HOMEPAD_MAX_ACCOUNTS the 409 is about
    // the whole Homepad, not the name, so it shows with the form errors.
    if (isAccountLimit(r)) setFormError(accountLimitMessage(r.error));
    else if (r.status === 409) setNameError('Another kid already has this name.');
    else if (r.status === 400) setNameError('Use 1–40 characters, with no special control characters.');
    else setFormError("Couldn't save. Try again.");
  }

  async function save() {
    if (!canSave) return;
    setNameError(null);
    setFormError(null);
    if (!trimmed) {
      setNameError('Enter a name.');
      return;
    }
    if ([...trimmed].length > MAX_NAME) {
      setNameError(`Use ${MAX_NAME} characters or fewer.`);
      return;
    }
    setBusy(true);
    try {
      let acct = saved;
      let createdNow = false;
      if (!acct) {
        const r = await createKid(trimmed, color);
        if (!r.ok || !r.account) return nameFailure(r);
        acct = r.account;
        createdNow = true;
      } else if (trimmed !== baseName || color !== baseColor) {
        const patch: { name?: string; avatarColor?: string } = {};
        if (trimmed !== baseName) patch.name = trimmed;
        if (color !== baseColor) patch.avatarColor = color;
        const r = await updateKid(acct.id, patch);
        if (!r.ok || !r.account) return nameFailure(r);
        acct = { ...acct, ...r.account };
      }
      if (acct !== saved) {
        setSaved(acct);
        setBaseName(acct.name);
        setName(acct.name);
        setBaseColor(color);
        onSaved(acct);
      }
      if (!sameSet(ids, baseIds)) {
        const ok = await setKidServices(acct.id, tickedInCatalog);
        if (!ok) {
          setFormError(
            createdNow
              ? `Saved ${acct.name}, but couldn't save their apps. Try again.`
              : `Couldn't save ${possessive(acct.name)} apps. Try again.`,
          );
          return;
        }
        setBaseIds(new Set(ids));
        acct = { ...acct, appCount: tickedInCatalog.length };
        setSaved(acct);
        onSaved(acct);
      }
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!saved) return;
    setStrip(null);
    setFormError(null);
    const ok = await deleteKid(saved.id);
    if (!ok) {
      setFormError(`Couldn't delete ${baseName}. Try again.`);
      return;
    }
    onDeleted(saved.id);
    onClose();
  }

  async function signOutDevice(d: KidDevice) {
    if (!saved) return;
    setDeviceError(null);
    const ok = await revokeKidSession(saved.id, d.id);
    if (!ok) {
      setDeviceError("Couldn't sign that device out. Try again.");
      return;
    }
    const next = devices.filter((x) => x.id !== d.id);
    setDevices(next);
    const acct = { ...saved, deviceCount: next.length };
    setSaved(acct);
    onSaved(acct);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Tab') {
      trapTab(e, dialogRef.current);
      return;
    }
    if (e.key !== 'Escape') return;
    // Stop here so the Admin Panel underneath (a window listener) never sees it:
    // one press, one layer.
    e.stopPropagation();
    if (strip) {
      setStrip(null);
      return;
    }
    attemptClose();
  }

  const colorChoices: AccentId[] = SWATCHES.includes(color as AccentId)
    ? SWATCHES
    : [...SWATCHES, color as AccentId];
  const nameErrId = `${uid}-name-err`;
  const signInHintId = `${uid}-signin-hint`;

  return createPortal(
    <Modal onDismiss={attemptClose} overlayClassName={OVERLAY} overlayTestId="kid-editor-overlay" escapeDismisses={false}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        data-testid="kid-editor"
        className={cn(PANEL, 'max-w-3xl')}
        onKeyDown={onKeyDown}
      >
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className={HEAD}>
            <h2 id={`${uid}-title`} className={TITLE}>
              {title}
            </h2>
            <Button type="button" variant="ghost" size="icon" aria-label={`Close ${title}`} onClick={attemptClose}>
              <XIcon aria-hidden="true" />
            </Button>
          </div>

          <div className={cn(BODY, 'gap-6')}>
            <div className="flex flex-wrap items-start gap-4">
              <div className="flex min-w-55 flex-1 flex-col gap-2">
                <label htmlFor={`${uid}-name`} className={LABEL}>
                  Name
                </label>
                <Input
                  ref={nameRef}
                  id={`${uid}-name`}
                  data-testid="kid-name"
                  value={name}
                  autoComplete="off"
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? nameErrId : undefined}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameError(null);
                  }}
                />
                {nameError && (
                  <p id={nameErrId} className={ERROR}>
                    {nameError}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <span id={`${uid}-color`} className={LABEL}>
                  Color
                </span>
                {/* One radio per swatch, each a 44px target. The ring is always
                    there and only changes colour when chosen, so nothing moves
                    (spec §3.1). */}
                <div role="radiogroup" aria-labelledby={`${uid}-color`} data-testid="kid-swatches" className="flex flex-wrap gap-1">
                  {colorChoices.map((id) => (
                    <label
                      key={id}
                      data-testid={`kid-swatch-${id}`}
                      className="group/swatch relative flex size-11 cursor-pointer items-center justify-center rounded-full"
                      title={IDENTITY_LABEL[id]}
                    >
                      <input
                        type="radio"
                        name={`${uid}-color`}
                        value={id}
                        checked={color === id}
                        onChange={() => setColor(id)}
                        className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-full opacity-0"
                      />
                      <span
                        aria-hidden="true"
                        className={cn(
                          'size-8 rounded-full ring-2 ring-transparent ring-offset-2 ring-offset-popover transition-[box-shadow] duration-(--duration-fast)',
                          'peer-checked:ring-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring',
                          IDENTITY_DOT[id],
                        )}
                      />
                      <span className="sr-only">{IDENTITY_LABEL[id]}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="settings-section-title flex-1">Apps {who} can see</h3>
                <span data-testid="kid-app-count" className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
                  {tickedInCatalog.length} of {total}
                </span>
                <Input
                  type="search"
                  aria-label="Search apps"
                  placeholder="Search apps"
                  className="w-full sm:w-56"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              {loaded && tickedInCatalog.length === 0 && (
                <p data-testid="kid-zero-warning" className={WARN}>
                  {who === 'this kid' ? 'This kid' : who} will see an empty dashboard.
                </p>
              )}

              {allowState === 'loading' && (
                <p className={NOTE} role="status">
                  Loading apps…
                </p>
              )}
              {allowState === 'error' && (
                <p className={ERROR}>
                  {saved
                    ? `Couldn't load ${possessive(baseName)} apps. Close this and try again.`
                    : "Couldn't load the apps. Close this and try again."}
                </p>
              )}
              {loaded && (
                <div data-testid="kid-checklist" className="flex flex-col gap-2">
                  {total === 0 && <p className={NOTE}>The catalog has no apps yet.</p>}
                  {total > 0 && visible.length === 0 && <p className={NOTE}>No apps match “{query.trim()}”.</p>}
                  {visible.map(({ section, apps }) => (
                    <ChecklistSection
                      key={section.key}
                      section={section}
                      apps={apps}
                      ids={ids}
                      open={q !== '' || expanded.has(section.key)}
                      theme={theme}
                      onToggleApp={toggleApp}
                      onToggleSection={() => toggleSection(section)}
                      onToggleOpen={() => toggleExpanded(section.key)}
                    />
                  ))}
                </div>
              )}
              <p className={NOTE}>New apps you add later stay hidden until you tick them.</p>
            </div>

            {saved && (
              <section data-testid="kid-devices" aria-labelledby={`${uid}-devices`} className="flex flex-col gap-2">
                <h3 id={`${uid}-devices`} className="settings-section-title">
                  Devices
                </h3>
                {devState === 'loading' && <p className={NOTE}>Loading devices…</p>}
                {devState === 'error' && <p className={ERROR}>Couldn't load devices.</p>}
                {devState === 'ready' && devices.length === 0 && <p className={NOTE}>No devices yet</p>}
                {devState === 'ready' && devices.length > 0 && (
                  <ul className="flex flex-col gap-2">
                    {devices.map((d) => {
                      const label = describeDevice(d.userAgent);
                      return (
                        <li
                          key={d.id}
                          data-testid="kid-device-row"
                          className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"
                        >
                          <span>
                            {label} · signed in {formatDay(d.createdAt)} · last used {formatAgo(d.lastSeenAt)}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            aria-label={`Sign out ${label}`}
                            onClick={() => void signOutDevice(d)}
                          >
                            Sign out
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {deviceError && <p className={ERROR}>{deviceError}</p>}
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="kid-signin-here"
                    disabled={dirty || busy}
                    aria-describedby={dirty ? signInHintId : undefined}
                    onClick={() => setSignInOpen(true)}
                  >
                    Sign in this device as {baseName}
                  </Button>
                  {dirty && (
                    <span id={signInHintId} className={NOTE}>
                      Save first
                    </span>
                  )}
                </div>
              </section>
            )}

            {formError && (
              <p role="alert" className={ERROR}>
                {formError}
              </p>
            )}
          </div>

          {strip === 'discard' ? (
            <div className={FOOT} role="group" aria-label="Unsaved changes" data-testid="kid-discard-confirm">
              <span className="flex-[1_1_240px] font-semibold text-foreground">
                {saved ? `Discard changes to ${baseName}?` : 'Discard this new kid?'}
              </span>
              <Button ref={keepRef} type="button" variant="outline" onClick={() => setStrip(null)}>
                Keep editing
              </Button>
              <Button type="button" variant="destructive" onClick={onClose}>
                Discard
              </Button>
            </div>
          ) : strip === 'delete' ? (
            <div className={FOOT} role="group" aria-label={`Delete ${baseName}`} data-testid="kid-delete-confirm">
              <span className="flex-[1_1_240px] font-semibold text-foreground">
                Delete {baseName}? Their devices are signed out and their favorites are removed.
              </span>
              <Button type="button" variant="outline" onClick={() => setStrip(null)}>
                Cancel
              </Button>
              <Button type="button" variant="destructive" onClick={() => void remove()}>
                Delete {baseName}
              </Button>
            </div>
          ) : (
            <div className={FOOT}>
              {saved && (
                <Button
                  type="button"
                  variant="ghost"
                  data-testid="kid-delete"
                  className="text-danger-text hover:bg-danger-subtle hover:text-danger-subtle-foreground"
                  onClick={() => setStrip('delete')}
                >
                  Delete {baseName}
                </Button>
              )}
              <span className="flex-1" />
              <Button type="button" variant="outline" onClick={attemptClose}>
                Cancel
              </Button>
              {/* "Saving…" takes Save's place at Save's width (spec §3.1). */}
              <Button type="submit" data-testid="kid-save" disabled={!canSave}>
                <Reserve labels={{ idle: 'Save', busy: 'Saving…' }} state={busy ? 'busy' : 'idle'} />
              </Button>
            </div>
          )}
        </form>
        {signInOpen && saved && (
          <SignInHereConfirm kidId={saved.id} kidName={baseName} onCancel={() => setSignInOpen(false)} />
        )}
      </div>
    </Modal>,
    document.body,
  );
}

function ChecklistSection({
  section,
  apps,
  ids,
  open,
  theme,
  onToggleApp,
  onToggleSection,
  onToggleOpen,
}: {
  section: Section;
  apps: Service[];
  ids: Set<string>;
  open: boolean;
  theme: 'light' | 'dark';
  onToggleApp: (id: string) => void;
  onToggleSection: () => void;
  onToggleOpen: () => void;
}) {
  const chipsId = useId();
  const n = section.apps.length;
  const ticked = section.apps.filter((a) => ids.has(a.id)).length;
  const state = ticked === 0 ? 'false' : ticked === n ? 'true' : 'mixed';
  const summary = state === 'true' ? `all (${n})` : state === 'false' ? `none (${n})` : `some (${ticked} of ${n})`;
  return (
    <div data-testid={`kid-section-${section.name}`} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm font-semibold text-foreground hover:bg-accent"
          aria-expanded={open}
          aria-controls={chipsId}
          onClick={onToggleOpen}
        >
          <ChevronRightIcon
            aria-hidden="true"
            className={cn('size-4 transition-transform duration-(--duration-fast)', open && 'rotate-90')}
          />
          {section.name}
        </button>
        {/* The section's tri-state: a checkbox drawn like the registry
            checkbox (--input rim; --primary fill with the mark when all or
            some are ticked), beside its words. */}
        <button
          type="button"
          role="checkbox"
          aria-checked={state}
          aria-label={`Select all in ${section.name}`}
          data-testid="kid-tristate"
          data-state={state}
          className="group/tri flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          onClick={onToggleSection}
        >
          <span
            aria-hidden="true"
            className="flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input bg-card text-primary-foreground group-data-[state=true]/tri:border-primary group-data-[state=true]/tri:bg-primary group-data-[state=mixed]/tri:border-primary group-data-[state=mixed]/tri:bg-primary"
          >
            {state === 'true' && <CheckIcon className="size-3.5" strokeWidth={3} />}
            {state === 'mixed' && <MinusIcon className="size-3.5" strokeWidth={3} />}
          </span>
          <span aria-hidden="true">{summary}</span>
        </button>
      </div>
      {/* One shape per chip (spec §3.1): a ticked app recolours the whole chip
          (fill, rim, text); its check sits in a slot that is always there, so
          ticking moves nothing. The native checkbox is the control. */}
      <div id={chipsId} className="flex flex-wrap gap-2 pl-2" hidden={!open}>
        {apps.map((a) => (
          <label
            key={a.id}
            data-testid="kid-chip"
            className={cn(
              'relative flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-card py-1 pr-3 pl-2 text-sm text-foreground',
              'transition-colors duration-(--duration-fast) hover:bg-accent',
              'has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground',
              'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring',
            )}
          >
            {/* The real checkbox, invisible, over the whole chip, rim included
                (44px): the chip is the target, and the chip draws the check. */}
            <input
              type="checkbox"
              className="peer absolute -inset-px cursor-pointer appearance-none rounded-full opacity-0"
              checked={ids.has(a.id)}
              onChange={() => onToggleApp(a.id)}
            />
            <CheckIcon aria-hidden="true" className="invisible size-4 shrink-0 peer-checked:visible" />
            <img src={iconSrc(a, theme, 0)} alt="" className="size-6 shrink-0 rounded-sm object-contain" />
            <span>{a.name}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
