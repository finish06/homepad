import { useId, useRef, useState } from 'react';
import { XIcon } from 'lucide-react';
import {
  assignCategory,
  createService,
  updateService,
  type Category,
  type Service,
  type ServiceInput,
} from '../api';
import { isSafeUrl } from '../lib/safeUrl';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { FormDialog, FormDialogBody, FormDialogFooter, FormDialogHeader, NATIVE_FIELD } from '@/components/local/form-dialog';

// Mirror of the backend slugify (homepad-api internal/storage/library.go):
// lowercase, runs of non-alphanumeric collapse to a single dash, no leading or
// trailing dash. "Plex Media Server" → "plex-media-server".
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Admin add/edit form for a catalog entry (A6). Passing a `service` puts it in
// edit mode (fields prefilled, PATCH on submit); omitting it is add mode (POST).
// SPEC-design-system-v2-migration R6 (U-4): the registry dialog as a bottom
// sheet below 640px and a centred dialog from 640px (FormDialog), the fields in
// Kare's order built from `field` + `input`, 16px text, the footer pinned.
// Server errors — 409 slug collision, 403 forbidden, 422/400 validation —
// surface inline via the Result `error` text, the same way AuthForm shows a
// failed login.
export default function ServiceForm({
  service,
  categories = [],
  onClose,
  onSaved,
}: {
  service?: Service;
  categories?: Category[];
  onClose: () => void;
  onSaved: (service: Service, mode: 'add' | 'edit') => void;
}) {
  const editing = service !== undefined;
  const [name, setName] = useState(service?.name ?? '');
  const [slug, setSlug] = useState(service?.slug ?? '');
  // While untouched, the slug tracks the name (slugified) so admins don't have
  // to fill it by hand — a blank slug otherwise guarantees a save error (#78).
  // Editing the slug directly, or opening an existing entry, stops the tracking.
  const [slugEdited, setSlugEdited] = useState(editing);
  const [url, setUrl] = useState(service?.url ?? '');
  const [description, setDescription] = useState(service?.description ?? '');
  const [icon, setIcon] = useState(service?.icon ?? '');
  // On add (the only mode the app renders — App.tsx mounts this form without a
  // `service`) the key is sent verbatim; blank = unmonitored.
  //
  // Edit mode is reachable only from tests: tiles are edited in TileEditModal. It
  // starts the field blank and omits a blank value from the PATCH, so an edit can
  // never clear an existing key. Corrected 2026-10-11 (#366): this used to say "the
  // API never returns gatus_key", which stopped being true in v25 — the read model
  // carries it. If edit mode is ever wired up, prefill `service?.gatus_key` and send
  // only on change, as TileEditModal does (decided on #368).
  const [gatusKey, setGatusKey] = useState('');
  // The catalog category the app belongs to ('' → Uncategorized). On add the
  // create endpoint can't set a category (#84), so a chosen one is filed via a
  // follow-up assignCategory PATCH; on edit we only re-file when it changed.
  const [categoryId, setCategoryId] = useState(service?.categoryId ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim() || !slug.trim() || !url.trim()) {
      setError('Name, slug and URL are required.');
      return;
    }
    // Scheme allowlist (see safeUrl.ts) — a stored javascript: URL would run
    // in every clicker's session. UX-level check; the API must enforce it too.
    if (!isSafeUrl(url.trim())) {
      setError('URL must be http:// or https://.');
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        const patch: Partial<ServiceInput> = {
          name: name.trim(),
          slug: slug.trim(),
          url: url.trim(),
          description,
          icon,
        };
        if (gatusKey.trim()) patch.gatus_key = gatusKey.trim();
        const r = await updateService(service.id, patch);
        if (!r.ok || !r.service) {
          setError(r.error ?? 'Could not save changes.');
          return;
        }
        let saved = r.service;
        // Re-file only when the admin actually picked a different category, to
        // avoid a redundant PATCH on an otherwise-unchanged category.
        if (categoryId !== (service.categoryId ?? '')) {
          const a = await assignCategory(saved.id, categoryId || null);
          if (!a.ok || !a.service) {
            setError(a.error ?? 'Saved the app, but could not set its category.');
            return;
          }
          saved = a.service;
        }
        onSaved(saved, 'edit');
      } else {
        const r = await createService({
          name: name.trim(),
          slug: slug.trim(),
          url: url.trim(),
          description,
          icon,
          gatus_key: gatusKey.trim(),
        });
        if (!r.ok || !r.service) {
          setError(r.error ?? 'Could not add the app.');
          return;
        }
        let saved = r.service;
        // The create endpoint ignores categoryId, so a chosen category is filed
        // with a follow-up PATCH (#84) — no more manual "move to category" step.
        if (categoryId) {
          const a = await assignCategory(saved.id, categoryId);
          if (!a.ok || !a.service) {
            setError(a.error ?? 'Added the app, but could not set its category.');
            return;
          }
          saved = a.service;
        }
        onSaved(saved, 'add');
      }
    } finally {
      setBusy(false);
    }
  }

  const title = editing ? 'Edit app' : 'Add app';
  const ids = useId();
  const id = (f: string) => `${ids}-${f}`;
  const nameRef = useRef<HTMLInputElement>(null);

  // Base UI's dialog owns Escape, outside press, the focus trap and focus
  // return; this form has no draft to protect, so both just close it.
  return (
    <FormDialog
      onDismiss={onClose}
      initialFocus={nameRef}
      data-testid="service-form-dialog"
      aria-labelledby={id('title')}
      aria-describedby={id('desc')}
    >
      {/* The dialog is named by its title; the form needs no second name (#874 review). */}
      <form data-testid="service-form" onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <FormDialogHeader>
          <div className="flex flex-col gap-1">
            <DialogTitle id={id('title')}>{title}</DialogTitle>
            <DialogDescription id={id('desc')}>
              {editing ? 'Changes this app in the shared library.' : 'Adds a new app to the shared library.'}
            </DialogDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="form-close"
            aria-label={`Close ${title}`}
            onClick={onClose}
            className="-mt-1 -mr-2 rounded-full"
          >
            <XIcon aria-hidden="true" />
          </Button>
        </FormDialogHeader>

        <FormDialogBody>
          <Field>
            <FieldLabel htmlFor={id('name')}>Name</FieldLabel>
            <Input
              id={id('name')}
              ref={nameRef}
              data-testid="field-name"
              value={name}
              aria-required="true"
              onChange={(e) => {
                setName(e.target.value);
                if (!slugEdited) setSlug(slugify(e.target.value));
              }}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor={id('slug')}>Slug</FieldLabel>
            <Input
              id={id('slug')}
              data-testid="field-slug"
              value={slug}
              aria-required="true"
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value);
              }}
              placeholder="e.g. plex-media-server"
            />
          </Field>

          <Field>
            <FieldLabel htmlFor={id('url')}>URL</FieldLabel>
            <Input id={id('url')} data-testid="field-url" value={url} aria-required="true" onChange={(e) => setUrl(e.target.value)} />
          </Field>

          <Field>
            <FieldLabel htmlFor={id('category')}>Category</FieldLabel>
            <select
              id={id('category')}
              data-slot="native-select"
              data-testid="field-category"
              value={categoryId ?? ''}
              onChange={(e) => setCategoryId(e.target.value)}
              className={`${NATIVE_FIELD} h-9`}
            >
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>

          <Field>
            <FieldLabel htmlFor={id('description')}>Description</FieldLabel>
            <Input
              id={id('description')}
              data-testid="field-description"
              value={description}
              placeholder="Optional"
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor={id('icon')}>Icon URL</FieldLabel>
            <Input
              id={id('icon')}
              data-testid="field-icon"
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              placeholder="e.g. https://cdn.example.com/plex.png"
            />
          </Field>

          <Field>
            <FieldLabel htmlFor={id('gatus')}>Gatus key</FieldLabel>
            <Input
              id={id('gatus')}
              data-testid="field-gatus_key"
              value={gatusKey}
              onChange={(e) => setGatusKey(e.target.value)}
              placeholder={editing ? 'leave blank to keep current' : 'e.g. plex — its Gatus monitor key'}
            />
          </Field>

          {/* Announced: the toast region behind this modal is hidden (#874 review). */}
          {error && (
            <FieldError data-testid="form-error" role="alert">
              {error}
            </FieldError>
          )}
        </FormDialogBody>

        <FormDialogFooter>
          <Button type="button" variant="outline" data-testid="form-cancel" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" data-testid="form-submit" disabled={busy} aria-busy={busy || undefined} className="relative">
            {/* Busy: the spinner sits over the label, which keeps its width
                (transparent, still the name), so nothing moves (spec §3.1). */}
            <span className={busy ? 'opacity-0' : undefined}>{editing ? 'Save' : 'Add app'}</span>
            {/* aria-busy on the button says it; the spinner is a picture, not a second name or a live region inside the button. */}
            {busy && <Spinner aria-hidden="true" className="absolute inset-0 m-auto" />}
          </Button>
        </FormDialogFooter>
      </form>
    </FormDialog>
  );
}
