import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createInvite, type CreatedInvite, type InviteRole, type RegistrationMode } from '../api';
import { accountLimitMessage, isAccountLimit } from '../lib/accountLimit';
import Modal from '../ui/Modal';
import { trapTab } from '../ui/trapTab';
import LinkOnce from './LinkOnce';
import { endDay } from './inviteFormat';
import { XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RadioGroup } from '@/components/local/radio-group';
import { Reserve } from '@/components/local/reserve';
import { cn } from '@/lib/utils';
import { BODY, ERROR, FOOT, HEAD, LABEL, NOTE, OVERLAY, PANEL, TITLE, WARN } from './layers';

// SPEC-household-basics UX §3.2–§3.3 (AC-008, AC-019, AC-022, AC-031) — "Add an
// adult". The admin names the adult and picks Member or Admin, and gets a link
// that works once, for 7 days. The link is shown once: the server keeps only a
// hash of it. The same modal shell as the kid editor.

const MAX_NAME = 40;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function nameProblem(raw: string): string | null {
  const name = raw.trim();
  if (CONTROL.test(name)) return 'Use letters, numbers and spaces.';
  if ([...name].length > MAX_NAME) return `Use ${MAX_NAME} characters or fewer.`;
  return null;
}

export default function AddAdultDialog({
  oidcEnabled,
  registration,
  onClose,
  onCreated,
}: {
  oidcEnabled: boolean;
  // The sign-up mode decides the PocketID line (SPEC-signin-hardening
  // AC-021). Unknown reads as invite_only.
  registration?: RegistrationMode;
  onClose: () => void;
  onCreated: (invite: CreatedInvite) => void;
}) {
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const uid = useId();
  const title = created ? `Invite for ${created.name}` : 'Add an adult';

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Tab') {
      trapTab(e, dialogRef.current);
      return;
    }
    if (e.key !== 'Escape') return;
    // One press, one layer: the Admin Panel underneath (a window listener)
    // never sees it. Nothing here is unsaved, so closing asks nothing.
    e.stopPropagation();
    onClose();
  }

  return createPortal(
    <Modal
      onDismiss={onClose}
      overlayClassName={OVERLAY}
      overlayTestId="add-adult-overlay"
      escapeDismisses={false}
      restoreFocus
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        data-testid="add-adult"
        className={cn(PANEL, 'max-w-[520px]')}
        onKeyDown={onKeyDown}
      >
        <div className={HEAD}>
          <h2 id={`${uid}-title`} className={TITLE}>
            {title}
          </h2>
          <Button type="button" variant="ghost" size="icon" aria-label={`Close ${title}`} onClick={onClose}>
            <XIcon aria-hidden="true" />
          </Button>
        </div>
        {created ? (
          <LinkOnce
            link={inviteLink(created.token)}
            intro={`Send ${created.name} this link.`}
            label="Invite link"
            shareTitle="Homepad invite"
            footer={[`It works once, until ${endDay(created.expiresAt)}. You won't see this link again.`]}
            onDone={onClose}
          />
        ) : (
          <InviteForm
            oidcEnabled={oidcEnabled}
            registration={registration}
            onCancel={onClose}
            onCreated={(inv) => {
              setCreated(inv);
              onCreated(inv);
            }}
          />
        )}
      </div>
    </Modal>,
    document.body,
  );
}

function InviteForm({
  oidcEnabled,
  registration,
  onCancel,
  onCreated,
}: {
  oidcEnabled: boolean;
  registration?: RegistrationMode;
  onCancel: () => void;
  onCreated: (invite: CreatedInvite) => void;
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<InviteRole>('member');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const uid = useId();

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const problem = nameProblem(name);
  const valid = name.trim() !== '' && !problem;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const r = await createInvite(name.trim(), role);
    setBusy(false);
    if (r.ok && r.invite) return onCreated(r.invite);
    setError(isAccountLimit(r) ? accountLimitMessage(r.error) : "Couldn't create the invite. Try again.");
  }

  // The form is the dialog's scrolling body and pinned footer.
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
      <div className={BODY}>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-name`} className={LABEL}>
            Name
          </label>
          <Input
            ref={nameRef}
            id={`${uid}-name`}
            value={name}
            autoComplete="off"
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${uid}-name-err` : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
          {problem && (
            <p id={`${uid}-name-err`} className={ERROR}>
              {problem}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <span id={`${uid}-role-label`} className={LABEL}>
            Role
          </span>
          {/* The registry radio-group stand-in (R6): one Tab stop, arrows
              choose, the chosen row recolours as a whole. */}
          <RadioGroup<InviteRole>
            aria-labelledby={`${uid}-role-label`}
            value={role}
            onValueChange={setRole}
            options={[
              { value: 'member', label: 'Member', description: 'Uses the dashboard. Keeps their own favorites and settings.' },
              { value: 'admin', label: 'Admin', description: 'Also adds apps, and manages accounts and settings.' },
            ]}
          />
          {role === 'admin' && <p className={WARN}>Admins can do everything you can, including inviting other admins.</p>}
        </div>

        <p className={NOTE}>
          You'll get a link to send them. It works once, for 7 days. They pick their own email and password.
        </p>
        {/* SPEC-signin-hardening AC-021, UX §5 — under invite_only, PocketID
            makes accounts only for the admin and member groups. */}
        {oidcEnabled && (
          <p className={NOTE}>
            {registration === 'open'
              ? 'They can also sign in with PocketID. No invite needed.'
              : 'PocketID only makes accounts for people in your admin or member group. Anyone else needs this invite. After they join, they can use PocketID too if it has the same email.'}
          </p>
        )}

        {error && (
          <p role="alert" className={ERROR}>
            {error}
          </p>
        )}
      </div>

      <div className={FOOT}>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!valid || busy}>
          <Reserve labels={{ idle: 'Create link', busy: 'Creating…' }} state={busy ? 'busy' : 'idle'} />
        </Button>
      </div>
    </form>
  );
}

// The page's own address, so the link points wherever the admin uses Homepad.
function inviteLink(token: string): string {
  return `${window.location.origin}/#invite=${encodeURIComponent(token)}`;
}
