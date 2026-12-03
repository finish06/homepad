import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { authConfig, login, register, type AuthConfig, type Result, type User } from '../api';
import { accountLimitMessage, isAccountLimit } from '../lib/accountLimit';
import { waitMessage } from '../lib/waitMessage';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  AuthAlert,
  AuthCard,
  AuthInput,
  AuthLabel,
  AuthLogo,
  AuthMain,
  AuthSecondaryAction,
  AuthSubmit,
  AuthSubtitle,
  AuthTitle,
} from './authCard';

// v27 login-glass — if a PocketID/OIDC redirect stalls (e.g. a PocketBase
// restart), the browser keeps our page on screen while the request hangs, so a
// bare spinner would spin forever. Reset the button after this window with a
// retry hint instead. 30s comfortably outlasts a healthy 302 round-trip.
const OIDC_TIMEOUT_MS = 30000;

// SPEC-household-basics AC-005, UX §2 — the sign-in card has three states, all
// on the same card: Set up Homepad (no adult account yet), Sign in with sign-up
// closed (no "Create account" at all), and Sign in with sign-up open (the card
// as it was). Until /api/auth/config answers, it renders the closed state, so
// "Create account" never flashes in and out.
type Mode = 'login' | 'register' | 'setup';

const SETUP_RACE = 'Someone else just finished setup. Sign in instead.';

export default function AuthForm({ onAuthed, ssoError }: { onAuthed: (u: User) => void; ssoError?: string }) {
  const [mode, setMode] = useState<Mode>('login');
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setErrorText] = useState('');
  // SPEC-ui-quick-wins AC-020 — every error shown is a NEW alert node (keyed on
  // this count), so a second failure with the same words is announced again
  // instead of leaving a live region whose text did not change.
  const [errorSeq, setErrorSeq] = useState(0);
  // Stable (useCallback over stable setters), so the OIDC timeout's closure
  // calls the same function as everything else.
  const setError = useCallback((msg: string) => {
    setErrorText(msg);
    if (msg) setErrorSeq((n) => n + 1);
  }, []);
  // SPEC-ui-quick-wins §3.7 — show/hide password and the Caps Lock hint.
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  // The caret to put back after a show/hide toggle (AC-018).
  const restoreCaret = useRef<[number, number] | null>(null);
  // Has the field ever had focus? Before that, its caret position means nothing.
  const everFocused = useRef(false);
  const passwordId = useId();
  const emailId = useId();
  const capsId = useId();
  // SPEC-signin-hardening UX §2 — the single sign-on line, for the code App
  // read from /#signin-error=. Its copy is a lazy module, loaded only when a
  // code is present (AC-020). It stays until the next try, a submit or
  // PocketID, which sets it to false; a module that lands after that is
  // dropped.
  const [sso, setSso] = useState<string | false>('');
  const [busy, setBusy] = useState(false);
  const [oidcBusy, setOidcBusy] = useState(false);
  const oidcTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintId = useId();

  useEffect(() => {
    let live = true;
    if (ssoError) import('./ssoMessage').then((m) => setSso((s) => s === '' && m.ssoMessage(ssoError)));
    authConfig().then((c) => {
      if (!live) return;
      setConfig(c);
      if (c.setupNeeded) setMode('setup');
    });
    // Clear a pending OIDC-timeout timer if the card unmounts mid-redirect.
    return () => {
      live = false;
      if (oidcTimer.current) clearTimeout(oidcTimer.current);
    };
    // Once, on mount: App hands over the code once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // AC-018 — after a show/hide toggle, focus and the caret go back into the
  // field, where they were (switching `type` can reset the selection).
  useLayoutEffect(() => {
    const caret = restoreCaret.current;
    const input = passwordRef.current;
    if (!caret || !input) return;
    restoreCaret.current = null;
    input.focus();
    input.setSelectionRange(caret[0], caret[1]);
    // Chrome resets the selection to 0 at the next style update after a
    // `type` change (measured in the browser gate; jsdom does not), so put it
    // back once more before that frame paints.
    const raf = requestAnimationFrame(() => {
      if (document.activeElement === input) input.setSelectionRange(caret[0], caret[1]);
    });
    return () => cancelAnimationFrame(raf);
  }, [showPassword]);

  function togglePassword() {
    const input = passwordRef.current;
    if (input) {
      const end = input.value.length;
      // A field that never had focus (autofill, or a click straight on the eye)
      // reports a caret of 0; put it at the end, where typing would continue.
      const focused = document.activeElement === input || everFocused.current;
      restoreCaret.current = focused
        ? [input.selectionStart ?? end, input.selectionEnd ?? end]
        : [end, end];
    }
    setShowPassword((v) => !v);
  }

  // A shown password is hidden again whenever the card changes what it is
  // for (sign in / create account / set up), so it never carries over.
  useEffect(() => {
    setShowPassword(false);
  }, [mode]);

  // AC-019 — read Caps Lock from every key event in the field; it can change
  // while the field has focus (the CapsLock key itself), so keyup counts too.
  function readCapsLock(e: React.KeyboardEvent<HTMLInputElement>) {
    setCapsLock(e.getModifierState?.('CapsLock') === true);
  }

  const canRegister = config?.registration === 'open';
  const oidcEnabled = config?.oidcEnabled === true;
  // UX §3 — the 429 line. The per-email lock touches only password sign-in,
  // so where the PocketID button shows, it's still a way in (S-2).
  const wait = (r: Result) =>
    waitMessage(r.retryAfter) + (oidcEnabled && mode !== 'setup' ? ' You can still use PocketID.' : '');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSso(false);
    // Hide a shown password on submit: it is not left on screen while the
    // request runs, and password managers offer to save a password field.
    setShowPassword(false);
    setBusy(true);
    try {
      if (mode !== 'login') {
        const r = await register(email, password);
        if (!r.ok) {
          // AC-003 — two people raced to set up; the other one won. The API
          // answers 403 (sign-up is closed now that an admin exists).
          if (mode === 'setup' && r.status === 403) {
            setConfig((c) => (c ? { ...c, setupNeeded: false } : c));
            setMode('login');
            setError(SETUP_RACE);
            return;
          }
          setError(
            r.status === 429 ? wait(r) : isAccountLimit(r) ? accountLimitMessage(r.error) : (r.error ?? 'registration failed'),
          );
          return;
        }
      }
      const r = await login(email, password);
      if (r.ok && r.user) {
        onAuthed(r.user);
      } else {
        setError(r.status === 429 ? wait(r) : (r.error ?? 'login failed'));
      }
    } finally {
      setBusy(false);
    }
  }

  function handlePocketId() {
    setError('');
    setSso(false);
    setOidcBusy(true);
    oidcTimer.current = setTimeout(() => {
      setOidcBusy(false);
      setError('PocketID timed out — try again or use email/password');
    }, OIDC_TIMEOUT_MS);
    // Full-page navigation to the OIDC start endpoint. On success the page is
    // replaced (the timer never fires); on a stalled redirect the timer resets us.
    window.location.assign('/api/auth/oidc/login');
  }

  const subtitle =
    mode === 'setup' ? 'Set up Homepad' : mode === 'register' ? 'Create your account' : 'Sign in to your dashboard';
  const cta = mode === 'setup' ? 'Create admin account' : mode === 'register' ? 'Create account' : 'Sign in';

  return (
    <AuthMain>
      <AuthCard>
        <form onSubmit={handleSubmit} className="auth-card">
          <AuthLogo />
          <AuthTitle>homepad</AuthTitle>
          <AuthSubtitle className="mt-1">{subtitle}</AuthSubtitle>
          {mode === 'setup' && <AuthSubtitle className="mt-1">This first account is the admin.</AuthSubtitle>}
          {sso && <AuthAlert className="mt-3">{sso}</AuthAlert>}

          <AuthLabel htmlFor={emailId} className="mt-5">
            Email
          </AuthLabel>
          <AuthInput
            id={emailId}
            type="email"
            required
            autoComplete="email"
            placeholder="you@home.lan"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          {/* SPEC-ui-quick-wins §3.7 — the label does not wrap the input, so
              the show/hide button beside it never joins the field's name. */}
          <AuthLabel htmlFor={passwordId} className="mt-4">
            Password
          </AuthLabel>
          <div className="relative">
            <AuthInput
              ref={passwordRef}
              id={passwordId}
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={readCapsLock}
              onKeyUp={readCapsLock}
              onFocus={() => {
                everFocused.current = true;
              }}
              onBlur={() => setCapsLock(false)}
              aria-describedby={
                [mode === 'setup' ? hintId : '', capsLock ? capsId : ''].filter(Boolean).join(' ') || undefined
              }
              className="pr-12"
            />
            {/* AC-018 — 44×44, type="button" so it never submits. Its name is its
                (visually hidden) text, not an aria-label, so it is not picked up
                as a label for the password field either. A mouse press must not
                take focus out of the field. */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="auth-password-toggle"
              aria-pressed={showPassword}
              onMouseDown={(e) => e.preventDefault()}
              onClick={togglePassword}
              className="absolute top-1.5 right-0 size-11 text-muted-foreground hover:bg-transparent hover:text-foreground"
            >
              <span className="sr-only">{showPassword ? 'Hide password' : 'Show password'}</span>
              <EyeIcon off={showPassword} />
            </Button>
          </div>
          {mode === 'setup' && (
            <AuthSubtitle id={hintId} className="mt-1.5 text-xs">
              At least 8 characters.
            </AuthSubtitle>
          )}
          {/* AC-019 — always in the DOM (empty when off), so the polite live
              region exists before its text appears and the hint is announced.
              R9 §3.1 (AC-D03): its line is reserved, so the hint appearing
              moves nothing below it. */}
          <p id={capsId} aria-live="polite" className="auth-caps mt-1.5 min-h-4 text-xs leading-4 text-muted-foreground">
            {capsLock ? 'Caps Lock is on' : ''}
          </p>

          {/* The error has a slot of its own (one line of the alert), so a
              one-line error appearing moves nothing below it (§3.1 AC-D03). */}
          <div className="auth-error-slot mt-2 min-h-12">{error && <AuthAlert key={errorSeq}>{error}</AuthAlert>}</div>

          <AuthSubmit busy={busy} busyLabel="Signing in…" className="mt-3">
            {cta}
          </AuthSubmit>

          {/* Only while sign-up is open: a kid who signs out on a closed install
              sees a plain sign-in and nothing else to do (UX §2). */}
          {canRegister && mode !== 'setup' && (
            <AuthSecondaryAction
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError('');
              }}
            >
              {mode === 'login' ? 'Create account' : 'Have an account? Sign in'}
            </AuthSecondaryAction>
          )}

          {/* No PocketID on Set up: an OIDC sign-in makes a member unless the
              provider's admin group says otherwise, so it can't be relied on to
              make the first admin. */}
          {oidcEnabled && mode !== 'setup' && (
            <>
              <div className="auth-divider my-4 flex items-center gap-3 text-xs text-muted-foreground">
                <span aria-hidden="true" className="h-px flex-1 bg-border" />
                or
                <span aria-hidden="true" className="h-px flex-1 bg-border" />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={handlePocketId}
                disabled={oidcBusy}
                className="auth-oidc min-h-[44px] w-full"
              >
                {oidcBusy ? (
                  <>
                    <Spinner aria-hidden="true" />
                    Signing in…
                  </>
                ) : (
                  'Log in with PocketID'
                )}
              </Button>
            </>
          )}
        </form>
      </AuthCard>
    </AuthMain>
  );
}

// The show/hide glyph: an eye, struck through while the password is shown
// (pressing it again hides it). aria-hidden; the button's text names it.
function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-5 w-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path strokeLinecap="round" d="M4 4l16 16" />}
    </svg>
  );
}
