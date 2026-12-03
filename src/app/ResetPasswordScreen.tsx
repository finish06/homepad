import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { logout, type User } from '../api';
import { acceptReset, lookupReset, type ResetInfo } from '../passwordApi';
import { endTime, newPasswordProblem, PW_HINT, PW_MISMATCH } from '../lib/passwordCopy';
import { waitMessage } from '../lib/waitMessage';
import {
  AuthAction,
  AuthAlert,
  AuthCard,
  AuthFieldError,
  AuthInput,
  AuthLabel,
  AuthLoading,
  AuthLogo,
  AuthMain,
  AuthPanel,
  AuthSecondaryAction,
  AuthSubmit,
  AuthSubtitle,
  AuthTitle,
} from './authCard';

// SPEC-password-reset-link AC-006…AC-009, AC-019, UX §3 — the reset screen,
// opened from a reset link (/#reset=…). It is the sign-in card again. App reads
// the token from the fragment and removes it from the address bar before this
// mounts; the token is sent only in POST bodies.
//
// The link is looked up first (looking up doesn't use it). Then: no session, or
// signed in as the same email, shows the form; signed in as someone else asks
// first (R-3). The API gives one 404 for every dead link, so the card gives one
// message too.

type Phase =
  | { kind: 'loading' }
  | { kind: 'ask'; info: ResetInfo }
  | { kind: 'live'; info: ResetInfo }
  | { kind: 'dead' }
  | { kind: 'retry'; wait?: number };

const TITLE = 'Set a new password';

export default function ResetPasswordScreen({
  token,
  user,
  onDone,
  onLeave,
  onSignedOut,
}: {
  token: string;
  // The account already signed in on this browser, if any.
  user: User | null;
  // Saved: this device is signed in as the account.
  onDone: (u: User) => void;
  // Drop the link: back to the dashboard, or to the sign-in card.
  onLeave: () => void;
  // "Sign out and continue" ended the existing session.
  onSignedOut: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [signedIn, setSignedIn] = useState(user !== null);

  useEffect(() => {
    if (phase.kind !== 'loading') return;
    let live = true;
    lookupReset(token).then((r) => {
      if (!live) return;
      if (r.ok && r.info) setPhase({ kind: user && user.email !== r.info.email ? 'ask' : 'live', info: r.info });
      else setPhase(r.status === 404 ? { kind: 'dead' } : { kind: 'retry', wait: r.retryAfter });
    });
    return () => {
      live = false;
    };
    // `user` is read once per lookup: signing out moves to the form directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase.kind, token]);

  async function signOutAndContinue(info: ResetInfo) {
    await logout();
    setSignedIn(false);
    onSignedOut();
    setPhase({ kind: 'live', info });
  }

  let body: ReactNode;
  switch (phase.kind) {
    case 'loading':
      // The card keeps the live form's height, so nothing jumps when it lands.
      body = (
        <AuthPanel title={TITLE} className="min-h-115">
          <AuthLoading label="Checking your link…" />
        </AuthPanel>
      );
      break;
    case 'ask': {
      const info = phase.info;
      body = (
        <AuthPanel title={TITLE}>
          <AuthSubtitle className="mt-1">
            {`You're signed in as ${user?.name || user?.email}. Sign out to use this reset link.`}
          </AuthSubtitle>
          <AuthAction onClick={() => void signOutAndContinue(info)}>
            Sign out and continue
          </AuthAction>
          <AuthSecondaryAction onClick={onLeave}>
            Keep me here
          </AuthSecondaryAction>
        </AuthPanel>
      );
      break;
    }
    case 'dead':
      body = (
        <AuthPanel title="This reset link doesn't work anymore.">
          <AuthSubtitle className="mt-2">Ask for a new one.</AuthSubtitle>
          <AuthAction onClick={onLeave}>
            {signedIn ? 'Go to my dashboard' : 'Go to sign in'}
          </AuthAction>
        </AuthPanel>
      );
      break;
    case 'retry':
      body = (
        <AuthPanel title={TITLE}>
          <AuthAlert className="mt-3">{waitMessage(phase.wait)}</AuthAlert>
          <AuthAction onClick={() => setPhase({ kind: 'loading' })}>
            Try again
          </AuthAction>
        </AuthPanel>
      );
      break;
    case 'live':
      body = <ResetForm token={token} info={phase.info} onDone={onDone} onDead={() => setPhase({ kind: 'dead' })} />;
      break;
  }

  return <AuthMain>{body}</AuthMain>;
}


type FieldErrors = { next?: string; again?: string; form?: string };

function ResetForm({
  token,
  info,
  onDone,
  onDead,
}: {
  token: string;
  info: ResetInfo;
  onDone: (u: User) => void;
  onDead: () => void;
}) {
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const nextRef = useRef<HTMLInputElement>(null);
  const againRef = useRef<HTMLInputElement>(null);
  const uid = useId();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // The two client checks run on Save, never while typing.
    const problem = newPasswordProblem(next);
    if (problem) {
      setErrors({ next: problem });
      nextRef.current?.focus();
      return;
    }
    if (again !== next) {
      setErrors({ again: PW_MISMATCH });
      againRef.current?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    const r = await acceptReset(token, next);
    setBusy(false);
    if (r.ok && r.user) return onDone(r.user);
    if (r.status === 404) return onDead();
    setErrors({ form: r.status === 429 ? waitMessage(r.retryAfter) : "Couldn't save the password. Try again." });
  }

  const describe = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;

  return (
    <AuthCard>
      <form onSubmit={save} className="auth-card" noValidate>
        <AuthLogo />
        <AuthTitle>
          {TITLE}{' '}
          <span className="auth-subtitle mt-1 block text-sm font-medium text-muted-foreground [overflow-wrap:anywhere]">
            {`for ${info.email}.`}
          </span>
        </AuthTitle>
        {/* Password managers save the new password against this account. */}
        <input type="email" autoComplete="username" value={info.email} readOnly hidden />

        <AuthLabel htmlFor={`${uid}-next`} className="mt-5">
          New password
        </AuthLabel>
        <AuthInput
          ref={nextRef}
          id={`${uid}-next`}
          type="password"
          autoComplete="new-password"
          value={next}
          disabled={busy}
          aria-invalid={errors.next ? true : undefined}
          aria-describedby={describe(errors.next && `${uid}-next-err`, `${uid}-hint`)}
          onChange={(e) => setNext(e.target.value)}
        />
        {errors.next && <AuthFieldError id={`${uid}-next-err`}>{errors.next}</AuthFieldError>}
        <AuthSubtitle id={`${uid}-hint`} className="mt-1.5 text-xs">
          {PW_HINT}
        </AuthSubtitle>

        <AuthLabel htmlFor={`${uid}-again`} className="mt-4">
          Type it again
        </AuthLabel>
        <AuthInput
          ref={againRef}
          id={`${uid}-again`}
          type="password"
          autoComplete="new-password"
          value={again}
          disabled={busy}
          aria-invalid={errors.again ? true : undefined}
          aria-describedby={errors.again ? `${uid}-again-err` : undefined}
          onChange={(e) => setAgain(e.target.value)}
        />
        {errors.again && <AuthFieldError id={`${uid}-again-err`}>{errors.again}</AuthFieldError>}

        <AuthSubtitle className="mt-4">Saving signs you out on your other devices.</AuthSubtitle>
        {errors.form && <AuthAlert className="mt-3">{errors.form}</AuthAlert>}

        <AuthSubmit busy={busy} busyLabel="Saving…">
          Save password
        </AuthSubmit>
        <AuthSubtitle className="mt-3 text-xs">{`The link ends ${endTime(info.expiresAt)}.`}</AuthSubtitle>
      </form>
    </AuthCard>
  );
}
