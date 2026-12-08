import { useEffect, useId, useRef, useState } from 'react';
import { DownloadIcon, XIcon } from 'lucide-react';
import { ImageOffIcon } from '@/components/local/icons';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { FormDialog, FormDialogBody, FormDialogFooter, FormDialogHeader, NATIVE_FIELD, type DismissReason } from '@/components/local/form-dialog';
import { RadioGroup } from '@/components/local/radio-group';
import { Switch } from '@/components/ui/switch';
import {
  deleteIcon,
  fetchIcon,
  updateService,
  uploadIcon,
  type Category,
  type ClickAction,
  type IconVariant,
  type Service,
} from '../api';
import { iconSrc, initialBadge, validateIconFile } from '../lib/icons';
import { addressKind, type AddressKind } from '../lib/sandbox';
import WidgetSection, { useWidgetEditor } from '../widgets/WidgetSection';

// The danger ghost button: red words, a danger tint on hover (one copy, #874 review).
const DANGER_GHOST = 'text-danger-text hover:bg-danger-subtle hover:text-danger-subtle-foreground';

// v23 §4.2 — each click action's description. Kare §8.1.2 — copy is "exact".
// The "(default)" marker lives in the description, never in the label; the
// Inline overlay line carries the block-embedding caveat itself.
// SPEC-design-system-v2-migration R6: the choice is a radio group (DS §2.7.4:
// "options with a description, or a choice that is submitted with a form"), so
// every option shows its description, not only the selected one.
const CLICK_ACTIONS: { value: ClickAction; label: string }[] = [
  { value: 'new_tab', label: 'New tab' },
  { value: 'same_tab', label: 'Same tab' },
  { value: 'iframe', label: 'Inline overlay' },
];
const CLICK_ACTION_HINT: Record<ClickAction, string> = {
  new_tab: 'Opens in a new browser tab. (default)',
  same_tab: 'Navigates this tab to the service.',
  // SPEC-ui-cleanup-18.3.0 AC-003 (#335) — a blocked site shows its own error in
  // the frame (onLoad still fires, so no fallback); the new-tab link only appears
  // when nothing loads within the deadline (IframeOverlay §5.5).
  iframe:
    'Embeds the service in an overlay panel. Some sites block embedding and show an error instead. If nothing loads, you get a link to open it in a new tab.',
};

// SPEC-iframe-sandbox-optin UX §2.3 — copy is exact. The UI never says
// "sandbox", "origin" or "cookies" (UX §4): the label says what the admin gets.
const SIGNIN_LABEL = 'Let this app keep its sign-in';
const SIGNIN_LINE: Record<AddressKind, string> = {
  other: 'Turn this on if the app asks you to sign in every time, or stays blank. Only for apps you trust.',
  same: "Not available for pages on this Homepad's own address.",
  unparseable: "Enter the app's full address first, like https://app.example.",
};

// v21 — Tile Edit Modal (specs/v21-tile-edit-modal.md §6, §8). An admin in edit
// mode taps a tile's pencil to edit that SHARED-CATALOG entry (Option A) without
// leaving the dashboard. Text fields (Title/URL/Description) + Category save in a
// single PATCH; icon PNG upload / Remove / Fetch-favicon fire IMMEDIATELY (§6.3),
// not on Save. Full WAI-ARIA dialog: role=dialog, focus trap, focus-on-Title,
// Esc/backdrop close, inline (never native) discard confirm. The pointer/paint/
// focus-trap behavior jsdom can't see is verified in the CDP browser gate.
// SPEC-design-system-v2-migration R6: the registry dialog (FormDialog: a bottom
// sheet below 640px, a centred dialog from 640px) owns the focus trap, focus
// return and scroll lock; Escape and the scrim still go through this
// component's stateful dismiss.
export default function TileEditModal({
  service,
  categories,
  onClose,
  onPatch,
  onToast,
  onRemove,
}: {
  service: Service;
  categories: Category[];
  // v22 — the icon preview now resolves the ACTIVE TAB's variant, not the app
  // theme, so `theme` is no longer read here; kept on the props for callers.
  theme: 'light' | 'dark';
  onClose: () => void;
  // Merge a partial into the grid's shared service so the tile reflects a live
  // icon change (immediate) or the saved text fields (on Save) without a reload.
  onPatch: (partial: Partial<Service>) => void;
  onToast: (message: string, kind: 'success' | 'error') => void;
  // SPEC-remove-tile §4.2 — "Remove app". The dialog only asks; the caller
  // closes it and removes the app (optimistic, with rollback). Without it the
  // dialog has no Remove button.
  onRemove?: (service: Service) => void;
}) {
  const [title, setTitle] = useState(service.name);
  const [url, setUrl] = useState(service.url);
  const [description, setDescription] = useState(service.description);
  const [iconUrl, setIconUrl] = useState(service.icon);
  const [categoryId, setCategoryId] = useState(service.categoryId ?? '');
  // v23 — the tile's click behavior. Absent on a pre-migration service reads as
  // 'new_tab' (AC-002/014), so the control opens on New tab for those too.
  const [clickAction, setClickAction] = useState<ClickAction>(service.clickAction ?? 'new_tab');
  // v25 §7 — the Gatus endpoint slug backing the tile's health meter. Prefills
  // from the read model (absent on a pre-v25 payload → ''), no format validation.
  const [gatusKey, setGatusKey] = useState(service.gatus_key ?? '');
  // SPEC-iframe-sandbox-optin §2.2 — "Let this app keep its sign-in". Absent on
  // an older server reads as off. The local value survives a switch to another
  // click action and back, and an address that greys the switch out.
  const savedKeepSignIn = service.iframeSameOrigin === true;
  const [keepSignIn, setKeepSignIn] = useState(savedKeepSignIn);
  // Local icon presence — flips live as immediate uploads/removes complete, so
  // the preview (and its cache-busting rev) tracks the new state before Save.
  const [iconLight, setIconLight] = useState(service.iconLight);
  const [iconDark, setIconDark] = useState(service.iconDark);
  const [rev, setRev] = useState(0);
  const [busy, setBusy] = useState(false);
  const [iconBusy, setIconBusy] = useState<null | 'upload' | 'fetch'>(null);
  const [iconError, setIconError] = useState('');
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  // SPEC-remove-tile §4.3 — the "Remove {name}?" footer strip (the whole app,
  // not an icon variant: that is confirmRemove above).
  const [confirmTileRemove, setConfirmTileRemove] = useState(false);
  // v22 §5.1 — the active icon theme tab. ALWAYS opens on 'light' (AC-007),
  // regardless of the app theme or which variant(s) exist.
  const [activeTab, setActiveTab] = useState<IconVariant>('light');
  // SPEC-status-widgets AC-024 — the Widget section's state. It shares this
  // modal's one Save and its dirty check (UX §6.2).
  const widget = useWidgetEditor(service);

  const headingId = useId();
  const titleId = useId();
  const urlId = useId();
  const clickActionId = useId();
  const signInLabelId = useId();
  const signInLineId = useId();
  const catId = useId();
  const iconUrlId = useId();
  const descId = useId();
  const gatusKeyId = useId();
  const lightTabId = useId();
  const darkTabId = useId();
  const iconPanelId = useId();

  const titleRef = useRef<HTMLInputElement>(null);
  // One hidden file input, retargeted to the active tab's variant (§5.2).
  const iconInputRef = useRef<HTMLInputElement>(null);
  const lightTabRef = useRef<HTMLButtonElement>(null);
  const darkTabRef = useRef<HTMLButtonElement>(null);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const removeKeepRef = useRef<HTMLButtonElement>(null);
  const tileRemoveRef = useRef<HTMLButtonElement>(null);
  const tileRemoveKeepRef = useRef<HTMLButtonElement>(null);
  // Set when Keep closes the remove strip, so focus goes back to "Remove app"
  // once the action row has mounted again (AC-003).
  const refocusTileRemove = useRef(false);

  // §8.2 note — open focus lands on Title (the field most often edited), not the
  // literal first focusable node (the ✕): FormDialog's initialFocus.

  // #321 (§8.4) — when the discard strip appears, focus its safe default ("Keep
  // editing") imperatively rather than via declarative autoFocus. The distinct
  // row keys (below) already remount the strip so the save-bug morph (#322) can't
  // happen; focusing by ref keeps focus management explicit and off the
  // autoFocus-on-remount timing the #322 issue implicated.
  useEffect(() => {
    if (confirmDiscard) keepEditingRef.current?.focus();
  }, [confirmDiscard]);

  // §8.5 — the remove confirm strip focuses its safe default ("Keep"), matching
  // the discard-strip pattern above (imperative, not autoFocus — the #322 morph).
  useEffect(() => {
    if (confirmRemove) removeKeepRef.current?.focus();
  }, [confirmRemove]);

  // SPEC-remove-tile §4.3 — same pattern for the app's remove strip: Keep is
  // focused when it appears, and "Remove app" gets focus back after Keep.
  useEffect(() => {
    if (confirmTileRemove) {
      tileRemoveKeepRef.current?.focus();
    } else if (refocusTileRemove.current) {
      refocusTileRemove.current = false;
      tileRemoveRef.current?.focus();
    }
  }, [confirmTileRemove]);

  function keepTile() {
    refocusTileRemove.current = true;
    setConfirmTileRemove(false);
  }

  // UX §2.4 — the switch shows only for Inline overlay, and is usable only for
  // an address on another origin. The live check is the overlay's own
  // (src/lib/sandbox.ts). Greyed out, it shows off, because that is what the
  // overlay does, and Save sends nothing for it (I-2).
  const showSignIn = clickAction === 'iframe';
  const signInKind = addressKind(url.trim());
  const signInUsable = showSignIn && signInKind === 'other';
  const sendKeepSignIn = signInUsable && keepSignIn !== savedKeepSignIn;

  // Dirtiness = any text field / category / Icon URL differing from its prefill.
  // Immediate icon PNG upload / Remove are NOT part of dirty tracking (§8.4).
  const dirty =
    title !== service.name ||
    url !== service.url ||
    description !== service.description ||
    iconUrl !== service.icon ||
    categoryId !== (service.categoryId ?? '') ||
    clickAction !== (service.clickAction ?? 'new_tab') ||
    gatusKey !== (service.gatus_key ?? '') ||
    sendKeepSignIn ||
    widget.dirty;

  const previewSvc: Service = { ...service, name: title, icon: iconUrl, iconLight, iconDark };
  // v22 §5.4 — the preview resolves the ACTIVE TAB's variant, not the app theme;
  // switching tabs shows that variant's icon (or its honest fallback).
  const previewSrc = iconSrc(previewSvc, activeTab, rev);

  // Per-tab icon state (§8.3) — which of the three designed states this tab is in.
  const hasVariant = activeTab === 'light' ? iconLight : iconDark;
  const otherVariant = activeTab === 'light' ? iconDark : iconLight;
  const hasUrl = iconUrl.trim() !== '';
  // State 3 (§8.3): truly empty — no PNG for this variant, no other variant, no
  // URL. Shows the explicit "No icon set" affordance instead of an initials badge
  // that would misleadingly read as "an icon is configured".
  const iconEmpty = !hasVariant && !otherVariant && !hasUrl;
  // State 2 (§8.3): this variant has no PNG but something else resolves — show the
  // resolved fallback at reduced emphasis with an honest note about what renders.
  const inheritNote = !hasVariant
    ? otherVariant
      ? `No ${activeTab} PNG — showing the ${activeTab === 'light' ? 'dark' : 'light'} icon.`
      : hasUrl
        ? 'No PNG for this mode — showing the URL fallback.'
        : ''
    : '';

  function attemptDismiss() {
    // SPEC-remove-tile — close or the scrim with the remove strip up drops the
    // strip first, so the discard question (or the close) shows at once.
    setConfirmTileRemove(false);
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }

  // Escape is STATEFUL here: with the discard strip up it means "keep editing",
  // with the remove strip up it means Keep, otherwise it is a dismiss. The
  // scrim is always a dismiss. (The focus trap, AC-012, is Base UI's.)
  function onDismiss(reason: DismissReason) {
    if (reason === 'escape') {
      if (confirmDiscard) {
        setConfirmDiscard(false);
        return;
      }
      // SPEC-remove-tile AC-003 — and with the remove strip up it means Keep.
      if (confirmTileRemove) {
        keepTile();
        return;
      }
    }
    attemptDismiss();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // SPEC-remove-tile §4.2 — no save while the remove strip is up (Enter in a
    // field would otherwise race a PATCH against the DELETE).
    if (confirmTileRemove || busy) return;
    setError('');
    if (!title.trim() || !url.trim()) {
      setError('Title and URL are required.');
      return;
    }
    setBusy(true);
    // UX §6.2 — the widget is written FIRST. Every check the server makes for a
    // 422 runs before anything is sent, and a widget failure stops the Save, so
    // the tile part is never saved without it.
    const w = await widget.save();
    if (!w.ok) {
      setBusy(false);
      if (w.message) {
        setError(w.message);
        onToast(w.message, 'error');
      }
      return;
    }
    const patch: Partial<Parameters<typeof updateService>[1]> = {};
    if (title.trim() !== service.name) patch.name = title.trim();
    if (url.trim() !== service.url) patch.url = url.trim();
    if (description !== service.description) patch.description = description;
    if (iconUrl !== service.icon) patch.icon = iconUrl;
    if (categoryId !== (service.categoryId ?? '')) patch.categoryId = categoryId || null;
    // v23 — include click_action only when it changed (no-op patches avoided, §4.3).
    if (clickAction !== (service.clickAction ?? 'new_tab')) patch.clickAction = clickAction;
    // v25 §8.8 — the Gatus slug, matching the clickAction shape: sent only when the
    // TRIMMED value differs from the prefill (a blank/whitespace value trims to ""
    // and clears monitoring — §8.5, AC-007). No format validation (AC-011).
    if (gatusKey.trim() !== (service.gatus_key ?? '')) patch.gatus_key = gatusKey.trim();
    // SPEC-iframe-sandbox-optin AC-009 — like clickAction, only when it changed;
    // never from a hidden or greyed-out switch (UX I-2).
    if (sendKeepSignIn) patch.iframeSameOrigin = keepSignIn;

    const r = await updateService(service.id, patch);
    setBusy(false);
    if (!r.ok || !r.service) {
      const msg = r.error ?? 'Could not save changes.';
      setError(msg);
      onToast(msg, 'error');
      return;
    }
    const categoryName = categoryId ? categories.find((c) => c.id === categoryId)?.name ?? null : null;
    // #342 — reflect the click_action the SERVER actually persisted, not the
    // optimistic local selection. If a backend silently drops it (e.g. one that
    // predates the click_action column), the tile shows the un-persisted value
    // immediately instead of a false success that reverts on the next reload.
    onPatch({
      name: title.trim(),
      url: url.trim(),
      description,
      icon: iconUrl,
      categoryId: categoryId || null,
      categoryName,
      clickAction: r.service.clickAction,
      // Server-authoritative too (#342): the overlay uses what was saved.
      iframeSameOrigin: r.service.iframeSameOrigin,
      // v25 — reflect the server-persisted slug (server-authoritative, like #342)
      // so a reopened modal prefills the saved key without waiting for a reload.
      gatus_key: r.service.gatus_key,
      // A removed widget leaves the tile at once; a new or changed one shows
      // on the next live poll, once the server has fetched it.
      ...(w.removed ? { widget: undefined } : {}),
    });
    onToast('Tile updated.', 'success');
    onClose();
  }

  async function onPickIcon(variant: IconVariant, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // let the same file be re-selected after an error
    if (!file) return;
    setIconError('');
    const verr = await validateIconFile(file);
    if (verr) {
      setIconError(verr);
      return;
    }
    setIconBusy('upload');
    const r = await uploadIcon(service.id, variant, file);
    setIconBusy(null);
    if (!r.ok) {
      setIconError(r.error ?? 'Could not upload the icon.');
      return;
    }
    if (variant === 'light') setIconLight(true);
    else setIconDark(true);
    setRev((v) => v + 1);
    onPatch(variant === 'light' ? { iconLight: true } : { iconDark: true });
  }

  // v22 §5.2 / AC-004 — remove ONLY the active tab's variant. The other variant
  // and the shared URL are left intact; iconSrc() naturally falls back to them.
  async function doRemove(variant: IconVariant) {
    setConfirmRemove(false);
    setIconError('');
    setIconBusy('upload');
    await deleteIcon(service.id, variant);
    setIconBusy(null);
    if (variant === 'light') setIconLight(false);
    else setIconDark(false);
    setRev((v) => v + 1);
    onPatch(variant === 'light' ? { iconLight: false } : { iconDark: false });
  }

  // v22 §6.4 / §8.6 — fetch the favicon into the ACTIVE tab's variant. The
  // backend downloads from the service's own registered URL and stores under
  // ?variant=. NOTE: the per-variant store depends on the backend honouring the
  // variant param (companion homepad-api change); a pre-v22 backend defaults to
  // 'light' (see api.fetchIcon).
  async function doFetch(variant: IconVariant) {
    if (!url.trim() || iconBusy) return;
    setIconError('');
    setIconBusy('fetch');
    const r = await fetchIcon(service.id, variant);
    setIconBusy(null);
    if (!r.ok) {
      setIconError(r.error ?? "Couldn't fetch a favicon from this URL.");
      return;
    }
    if (variant === 'light') setIconLight(true);
    else setIconDark(true);
    setRev((v) => v + 1);
    onPatch(variant === 'light' ? { iconLight: true } : { iconDark: true });
  }

  // Switching tabs is a pure UI state change (AC-006) — it fires no network and
  // discards no pending edits. It resets the per-tab confirm/error so a strip
  // opened on one variant never bleeds into the other (§5.4).
  function selectTab(variant: IconVariant) {
    setActiveTab(variant);
    setConfirmRemove(false);
    setIconError('');
  }

  // §6.2 — automatic-activation tabs: ← / → move focus AND activate. With two
  // mutually-exclusive tabs both arrows just toggle to the other (wrap both ways).
  function onTabKeyDown(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next: IconVariant = activeTab === 'light' ? 'dark' : 'light';
    selectTab(next);
    (next === 'light' ? lightTabRef : darkTabRef).current?.focus();
  }


  return (
    <FormDialog
      onDismiss={onDismiss}
      initialFocus={titleRef}
      data-testid="tile-edit-modal"
      aria-labelledby={headingId}
    >
      <form className="tile-edit-form flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
        <FormDialogHeader>
          <div className="flex min-w-0 flex-col gap-1">
            <DialogTitle id={headingId}>Edit tile</DialogTitle>
            <DialogDescription data-testid="tile-edit-subtitle">{service.name} · shared catalog</DialogDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-mt-1 -mr-2 rounded-full"
            data-testid="tile-edit-close"
            aria-label="Close edit tile"
            onClick={attemptDismiss}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </FormDialogHeader>

        <FormDialogBody>
          <Field>
            <FieldLabel htmlFor={titleId}>Title</FieldLabel>
            <Input
              id={titleId}
              ref={titleRef}
              data-testid="tile-field-title"
              type="text"
              value={title}
              aria-required="true"
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor={urlId}>URL</FieldLabel>
            <Input
              id={urlId}
              data-testid="tile-field-url"
              type="url"
              value={url}
              aria-required="true"
              onChange={(e) => setUrl(e.target.value)}
            />
          </Field>

          {/* v23 §4 / #428 — the click action, URL-adjacent because it controls
              how the URL is navigated. R6: a radio group, one row per option
              with its description (Kare §8.1.2 copy), each row a ≥44px target.
              Selection is LOCAL state only (§8.1.5): nothing is sent until Save,
              and Save includes click_action only when it changed. */}
          <div className="flex flex-col gap-2" data-testid="tile-click-action-field">
            <span className="text-sm leading-5 font-medium text-foreground" id={clickActionId}>
              Click action
            </span>
            <RadioGroup
              aria-labelledby={clickActionId}
              value={clickAction}
              onValueChange={setClickAction}
              options={CLICK_ACTIONS.map((a) => ({
                value: a.value,
                label: a.label,
                description: CLICK_ACTION_HINT[a.value],
                testId: `tile-click-action-${a.value}`,
              }))}
            />
            {/* SPEC-iframe-sandbox-optin UX §2, §4 — the My settings switch markup.
                Greyed out uses aria-disabled, not disabled, so it stays in the tab
                order and a screen reader hears why. Clicks and Space do nothing
                then; Enter never toggles it (Enter in this form is Save). */}
            {showSignIn && (
              <>
                <div className="flex min-h-[44px] justify-between gap-3">
                  <span id={signInLabelId} className="tile-edit-label pt-3">
                    {SIGNIN_LABEL}
                  </span>
                  <Switch
                    nativeButton
                    render={<button type="button" />}
                    data-testid="tile-signin-switch"
                    checked={signInUsable && keepSignIn}
                    aria-disabled={signInUsable ? undefined : true}
                    // UX §4 — greyed out draws the switch as the registry's
                    // disabled one (muted track, muted thumb) while it stays
                    // focusable; the reason line below keeps its full colour.
                    className="self-center aria-disabled:cursor-not-allowed aria-disabled:[&_[data-slot=switch-track]]:border-input aria-disabled:[&_[data-slot=switch-track]]:bg-muted aria-disabled:[&_[data-slot=switch-thumb]]:bg-muted-foreground aria-disabled:[&_[data-slot=switch-thumb]]:shadow-none"
                    aria-labelledby={signInLabelId}
                    aria-describedby={signInLineId}
                    onCheckedChange={() => {
                      if (signInUsable) setKeepSignIn((v) => !v);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.preventDefault();
                    }}
                  />
                </div>
                <p id={signInLineId} className="tile-edit-help" data-testid="tile-signin-help" aria-live="polite">
                  {SIGNIN_LINE[signInKind]}
                </p>
              </>
            )}
          </div>

          <Field>
            <FieldLabel htmlFor={catId}>Category</FieldLabel>
            <select
              id={catId}
              data-slot="native-select"
              data-testid="tile-field-category"
              className={`${NATIVE_FIELD} h-9`}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>

          {/* Icon compound panel (v22 §8). A two-tab ARIA tablist (Light/Dark) →
              per-variant tabpanel → shared URL fallback below a divider. Same
              variant-specific endpoints, no schema change. */}
          <div className="tile-icon-panel" data-testid="tile-icon-panel">
            {/* §8.1 — a segmented control that is still a WAI-ARIA tablist: the
                roles are independent of the visual treatment (automatic-activation,
                arrow-key nav). */}
            <div
              className="tile-icon-tabs"
              role="tablist"
              aria-label="Icon theme"
              data-testid="tile-icon-tablist"
              onKeyDown={onTabKeyDown}
            >
              <button
                ref={lightTabRef}
                type="button"
                role="tab"
                id={lightTabId}
                aria-selected={activeTab === 'light'}
                aria-controls={iconPanelId}
                tabIndex={activeTab === 'light' ? 0 : -1}
                className={`tile-icon-tab${activeTab === 'light' ? ' is-active' : ''}`}
                data-testid="tile-icon-tab-light"
                onClick={() => selectTab('light')}
              >
                <span className="tile-icon-tab-dot" aria-hidden="true" />
                Light Mode
              </button>
              <button
                ref={darkTabRef}
                type="button"
                role="tab"
                id={darkTabId}
                aria-selected={activeTab === 'dark'}
                aria-controls={iconPanelId}
                tabIndex={activeTab === 'dark' ? 0 : -1}
                className={`tile-icon-tab${activeTab === 'dark' ? ' is-active' : ''}`}
                data-testid="tile-icon-tab-dark"
                onClick={() => selectTab('dark')}
              >
                <span className="tile-icon-tab-dot" aria-hidden="true" />
                Dark Mode
              </button>
            </div>

            {/* §8.2–8.3 — one tabpanel that swaps to the active variant. */}
            <div
              className="tile-icon-tabpanel"
              role="tabpanel"
              id={iconPanelId}
              aria-labelledby={activeTab === 'light' ? lightTabId : darkTabId}
              data-testid="tile-icon-tabpanel"
            >
              <div className="tile-icon-row">
                {iconEmpty ? (
                  // §8.3 state 3 — explicit empty state, NOT a bare initials badge.
                  <span className="tile-icon-preview is-empty" data-testid="tile-icon-empty">
                    {/* SPEC-edit-mode-controls AC-027 — an icon, not ▢ text. */}
                    <ImageOffIcon className="tile-icon-empty-glyph" size={20} />
                    <span className="tile-icon-empty-label">No icon set</span>
                  </span>
                ) : (
                  <span
                    className={`tile-icon-preview${iconBusy ? ' is-busy' : ''}${inheritNote ? ' is-inherited' : ''}`}
                    data-testid="tile-icon-preview-box"
                  >
                    <img
                      src={previewSrc}
                      alt={activeTab === 'light' ? 'Light-mode icon preview' : 'Dark-mode icon preview'}
                      data-testid="tile-icon-preview"
                      data-fallback={initialBadge(title)}
                      onError={(e) => {
                        const img = e.currentTarget;
                        const fb = img.dataset.fallback;
                        if (fb && img.src !== fb) img.src = fb;
                      }}
                    />
                    {iconBusy && (
                      <span className="tile-icon-spinner" role="status" aria-live="polite">
                        {iconBusy === 'fetch' ? 'Fetching…' : 'Uploading…'}
                      </span>
                    )}
                  </span>
                )}

                <div className="tile-icon-controls">
                  <Button
                    type="button"
                    variant="secondary"
                    data-testid="tile-icon-upload"
                    disabled={iconBusy !== null}
                    onClick={() => iconInputRef.current?.click()}
                  >
                    Upload PNG
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="tile-icon-fetch"
                    disabled={!url.trim() || iconBusy !== null}
                    aria-disabled={!url.trim() || undefined}
                    title={!url.trim() ? 'Enter a URL first' : undefined}
                    onClick={() => doFetch(activeTab)}
                  >
                    {/* R6: the ⭳ glyph isn't in Inter; the icon set's arrow is. */}
                    <DownloadIcon aria-hidden="true" />
                    Fetch from URL
                  </Button>
                  {confirmRemove ? (
                    // §8.5 — inline, variant-specific confirm; Keep is the focused
                    // safe default. Never native confirm().
                    <div
                      className="tile-icon-remove-confirm"
                      role="alert"
                      data-testid="tile-icon-remove-confirm"
                    >
                      <span className="tile-edit-help">Remove {activeTab} icon?</span>
                      <Button
                        ref={removeKeepRef}
                        type="button"
                        variant="ghost"
                        data-testid="tile-icon-remove-no"
                        onClick={() => setConfirmRemove(false)}
                      >
                        Keep
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className={DANGER_GHOST}
                        data-testid="tile-icon-remove-yes"
                        onClick={() => doRemove(activeTab)}
                      >
                        Remove
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      className={cn('self-start', DANGER_GHOST)}
                      data-testid="tile-icon-remove"
                      disabled={iconBusy !== null}
                      onClick={() => {
                        // One question at a time: the app's remove strip closes.
                        setConfirmTileRemove(false);
                        setConfirmRemove(true);
                      }}
                    >
                      Remove {activeTab} icon
                    </Button>
                  )}
                </div>

                {/* One CSS-hidden file input, retargeted to the active tab's
                    variant; the visible Upload PNG button forwards activation so
                    keyboard users are covered (§6.4). Out of the tab order. */}
                <input
                  ref={iconInputRef}
                  data-testid="tile-icon-upload-input"
                  className="sr-only"
                  type="file"
                  accept="image/png"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(e) => onPickIcon(activeTab, e)}
                />
              </div>

              {inheritNote && (
                <p className="tile-icon-inherit" data-testid="tile-icon-inherit-note">
                  {inheritNote}
                </p>
              )}
              {iconEmpty && (
                <p className="tile-edit-help tile-icon-empty-hint">
                  Tile will show its initials badge in {activeTab} theme.
                </p>
              )}
              {iconError && (
                <p className="tile-edit-icon-error" role="alert" data-testid="tile-icon-error">
                  {iconError}
                </p>
              )}
            </div>

            {/* §8.4 — the shared services.icon URL, OUTSIDE the tabpanel and below
                a divider so it reads as applying to BOTH modes, not to the tab.
                "both modes" is plain text beside the label (one shape per
                control, spec §3.1: no pill). */}
            <Field className="tile-icon-url-field">
              <div className="flex items-baseline gap-2">
                <FieldLabel htmlFor={iconUrlId}>URL fallback</FieldLabel>
                <span className="text-xs leading-4 font-medium text-muted-foreground">both modes</span>
              </div>
              <Input
                id={iconUrlId}
                data-testid="tile-field-icon-url"
                type="url"
                value={iconUrl}
                placeholder="https://cdn.example.com/icon.png"
                onChange={(e) => setIconUrl(e.target.value)}
              />
              <p className="tile-edit-help">Used when no PNG is uploaded for a mode.</p>
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor={descId}>Description</FieldLabel>
            <textarea
              id={descId}
              data-slot="native-textarea"
              data-testid="tile-field-description"
              className={`${NATIVE_FIELD} min-h-[76px] resize-y py-2 leading-6`}
              value={description}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>

          {/* v25 §8 — the Gatus endpoint key (slug). Last field in the body, below
              Description. Plain text input (NOT type=url — the value is a slug, not
              a URL; §8.8). No format validation, no modal error: a wrong key
              resolves to UNKNOWN on the tile, never here (§8.5). */}
          <Field>
            <FieldLabel htmlFor={gatusKeyId}>Gatus endpoint key</FieldLabel>
            <Input
              id={gatusKeyId}
              data-testid="tile-field-gatus-key"
              type="text"
              value={gatusKey}
              placeholder="e.g. kube_plex"
              onChange={(e) => setGatusKey(e.target.value)}
            />
            <p className="tile-edit-help" data-testid="tile-gatus-key-help">
              The endpoint key from your Gatus config — its group_name (e.g. kube_plex). Leave blank to disable
              health monitoring.
            </p>
          </Field>

          <WidgetSection editor={widget} tileUrl={service.url} />

          {/* role="alert": while this modal is open the toast region behind it
              is hidden from screen readers, so the error is announced here
              (#874 review). */}
          {error && (
            <FieldError data-testid="tile-edit-error" role="alert">
              {error}
            </FieldError>
          )}
        </FormDialogBody>

        {/* Three footer rows with distinct keys, so React remounts rather than
            morphs the pressed button into Save (#322, SPEC-remove-tile AC-007).
            The footer itself is pinned (FormDialogFooter). */}
        <FormDialogFooter>
          {confirmTileRemove && onRemove ? (
            <div
              key="remove"
              className="tile-edit-actions tile-remove-confirm flex w-full flex-wrap items-center justify-between gap-3"
              data-testid="tile-remove-confirm"
              role="alertdialog"
              aria-label={`Remove ${service.name}`}
            >
              <p className="m-0 flex-[1_1_16rem] text-sm leading-5 text-foreground">
                <strong>Remove {service.name}?</strong> It goes from every dashboard in the household.
              </p>
              <div className="ml-auto flex gap-3">
                <Button type="button" ref={tileRemoveKeepRef} variant="outline" data-testid="tile-remove-keep" onClick={keepTile}>
                  Keep
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  data-testid="tile-remove-yes"
                  disabled={busy || iconBusy !== null}
                  onClick={() => onRemove(service)}
                >
                  Remove app
                </Button>
              </div>
            </div>
          ) : confirmDiscard ? (
            <div
              key="discard"
              className="tile-edit-actions tile-edit-discard flex w-full flex-wrap items-center justify-between gap-3"
              data-testid="tile-discard-confirm"
              role="alert"
            >
              <span className="text-sm leading-5 font-semibold text-foreground">Discard changes?</span>
              <div className="ml-auto flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  data-testid="tile-discard-keep"
                  ref={keepEditingRef}
                  onClick={() => setConfirmDiscard(false)}
                >
                  Keep editing
                </Button>
                <Button type="button" variant="destructive" data-testid="tile-discard-yes" onClick={onClose}>
                  Discard
                </Button>
              </div>
            </div>
          ) : (
            <div key="actions" className="tile-edit-actions flex w-full flex-wrap items-center justify-end gap-3">
              {onRemove && (
                <Button
                  type="button"
                  ref={tileRemoveRef}
                  variant="ghost"
                  className={cn('tile-edit-remove mr-auto', DANGER_GHOST)}
                  data-testid="tile-remove"
                  disabled={busy || iconBusy !== null}
                  onClick={() => {
                    // One question at a time: the icon's own remove confirm closes.
                    setConfirmRemove(false);
                    setConfirmTileRemove(true);
                  }}
                >
                  Remove app
                </Button>
              )}
              <Button type="button" variant="outline" data-testid="tile-edit-cancel" onClick={attemptDismiss}>
                Cancel
              </Button>
              <Button type="submit" data-testid="tile-edit-save" disabled={busy}>
                {/* Both labels share one grid cell; the hidden one holds the
                    width, so Save → Saving… moves nothing (spec §3.1). */}
                <span className="grid">
                  <span className="col-start-1 row-start-1">{busy ? 'Saving…' : 'Save'}</span>
                  <span className="invisible col-start-1 row-start-1" aria-hidden="true">
                    {busy ? 'Save' : 'Saving…'}
                  </span>
                </span>
              </Button>
            </div>
          )}
        </FormDialogFooter>
      </form>
    </FormDialog>
  );
}
