import { useEffect, useId, useState, type ReactNode } from 'react';
import { acceptInvite, logout, lookupInvite, type InviteInfo, type User } from '../api';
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

// SPEC-household-basics AC-020, UX §4 — the Join screen, opened from an invite
// link (/#invite=…). It is the sign-in card again, in one of four states:
// already signed in (ask first), loading, live (the join form) and dead. The
// API gives one 404 for every dead link, so the card gives one message too.
// App reads the token from the fragment and removes it from the address bar
// before this mounts; the token is sent only in POST bodies.

type Phase =
  | { kind: 'ask' }
  | { kind: 'loading' }
  | { kind: 'live'; invite: InviteInfo }
  | { kind: 'dead' }
  | { kind: 'retry'; wait?: number };

function endDay(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function JoinScreen({
  token,
  user,
  onJoined,
  onLeave,
  onSignedOut,
}: {
  token: string;
  // The account already signed in on this browser, if any.
  user: User | null;
  // Joined: the new adult is signed in.
  onJoined: (u: User) => void;
  // Drop the invite: back to the dashboard, or to the sign-in card.
  onLeave: () => void;
  // "Sign out and continue" ended the existing session.
  onSignedOut: () => void;
}) {
  const [phase, setPhase] = useState<Phase>(user ? { kind: 'ask' } : { kind: 'loading' });

  useEffect(() => {
    if (phase.kind !== 'loading') return;
    let live = true;
    lookupInvite(token).then((r) => {
      if (!live) return;
      if (r.ok && r.invite) setPhase({ kind: 'live', invite: r.invite });
      else if (r.status === 404) setPhase({ kind: 'dead' });
      else setPhase({ kind: 'retry', wait: r.retryAfter });
    });
    return () => {
      live = false;
    };
  }, [phase.kind, token]);

  async function signOutAndContinue() {
    await logout();
    onSignedOut();
    setPhase({ kind: 'loading' });
  }

  let body: ReactNode;
  switch (phase.kind) {
    case 'ask':
      body = (
        <AuthPanel title="Join Homepad">
          <AuthSubtitle className="mt-1">
            {`You're signed in as ${user?.name || user?.email}. Sign out to use this invite.`}
          </AuthSubtitle>
          <AuthAction onClick={() => void signOutAndContinue()}>
            Sign out and continue
          </AuthAction>
          <AuthSecondaryAction onClick={onLeave}>
            Keep me here
          </AuthSecondaryAction>
        </AuthPanel>
      );
      break;
    case 'loading':
      // The card keeps the live form's height, so nothing jumps when it lands.
      body = (
        <AuthPanel title="Join Homepad" className="min-h-105">
          <AuthLoading label="Checking your invite…" />
        </AuthPanel>
      );
      break;
    case 'dead':
      body = (
        <AuthPanel title="This invite link doesn't work anymore.">
          <AuthSubtitle className="mt-2">Ask for a new one.</AuthSubtitle>
          <AuthAction onClick={onLeave}>
            Go to sign in
          </AuthAction>
        </AuthPanel>
      );
      break;
    case 'retry':
      body = (
        <AuthPanel title="Join Homepad">
          <AuthAlert className="mt-3">{waitMessage(phase.wait)}</AuthAlert>
          <AuthAction onClick={() => setPhase({ kind: 'loading' })}>
            Try again
          </AuthAction>
        </AuthPanel>
      );
      break;
    case 'live':
      body = (
        <JoinForm
          token={token}
          invite={phase.invite}
          onJoined={onJoined}
          onLeave={onLeave}
          onDead={() => setPhase({ kind: 'dead' })}
        />
      );
      break;
  }

  return <AuthMain>{body}</AuthMain>;
}


function JoinForm({
  token,
  invite,
  onJoined,
  onLeave,
  onDead,
}: {
  token: string;
  invite: InviteInfo;
  onJoined: (u: User) => void;
  onLeave: () => void;
  onDead: () => void;
}) {
  const [name, setName] = useState(invite.name);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [emailTaken, setEmailTaken] = useState(false);
  const [error, setError] = useState('');
  const hintId = useId();
  const takenId = useId();
  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setEmailTaken(false);
    const r = await acceptInvite({ token, email, password, name: name.trim() || invite.name });
    setBusy(false);
    if (r.ok && r.user) return onJoined(r.user);
    if (r.status === 404) return onDead();
    if (r.status === 409) return setEmailTaken(true);
    if (r.status === 429) return setError(waitMessage(r.retryAfter));
    if (r.status === 400 && r.error) return setError(r.error);
    setError("Couldn't join. Try again.");
  }

  return (
    <AuthCard>
      <form onSubmit={join} className="auth-card">
        <AuthLogo />
        <AuthTitle>Join Homepad</AuthTitle>
        <AuthSubtitle className="mt-1">{`${invite.inviterName} invited you.`}</AuthSubtitle>
        <AuthSubtitle>{invite.role === 'admin' ? "You'll be an admin." : "You'll be a member."}</AuthSubtitle>

        <AuthLabel htmlFor={nameId} className="mt-5">
          Name
        </AuthLabel>
        <AuthInput
          id={nameId}
          required
          autoComplete="name"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <AuthLabel htmlFor={emailId} className="mt-4">
          Email
        </AuthLabel>
        <AuthInput
          id={emailId}
          type="email"
          required
          autoComplete="email"
          placeholder="you@home.lan"
          value={email}
          aria-invalid={emailTaken || undefined}
          aria-describedby={emailTaken ? takenId : undefined}
          onChange={(e) => {
            setEmail(e.target.value);
            setEmailTaken(false);
          }}
        />
        {emailTaken && (
          <AuthFieldError id={takenId}>
            That email already has an account. Sign in instead.{' '}
            <button type="button" onClick={onLeave} className="auth-link text-link underline underline-offset-4">
              Sign in
            </button>
          </AuthFieldError>
        )}

        <AuthLabel htmlFor={passwordId} className="mt-4">
          Password
        </AuthLabel>
        <AuthInput
          id={passwordId}
          type="password"
          required
          autoComplete="new-password"
          placeholder="••••••••"
          value={password}
          aria-describedby={hintId}
          onChange={(e) => setPassword(e.target.value)}
        />
        <AuthSubtitle id={hintId} className="mt-1.5 text-xs">
          At least 8 characters.
        </AuthSubtitle>

        {error && <AuthAlert className="mt-3">{error}</AuthAlert>}

        <AuthSubmit busy={busy} busyLabel="Joining…">
          Join
        </AuthSubmit>
        <AuthSubtitle className="mt-3 text-xs">{`The link ends ${endDay(invite.expiresAt)}.`}</AuthSubtitle>
      </form>
    </AuthCard>
  );
}
