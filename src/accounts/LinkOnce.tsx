import { useEffect, useId, useRef, useState } from 'react';
import { canCopy, copyHint } from '../lib/copyText';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Reserve } from '@/components/local/reserve';
import { BODY, FOOT, LABEL, NOTE } from './layers';

// SPEC-household-basics UX §3.3 and SPEC-password-reset-link UX §2.2 — the
// link-once view the invite dialog and the reset-link dialog share: the link
// in a read-only field, Copy (reads "Copied" for 2 seconds) and Share… where
// the browser has a share sheet. Browsers block the clipboard on plain http (a
// LAN address), so there the field is selected instead, with how to copy it.
// The server keeps only a hash, so this is the one time the link is shown.
// canCopy and copyHint are shared with every other Copy button (lib/copyText).

export default function LinkOnce({
  link,
  intro,
  label,
  shareTitle,
  footer,
  focusCopy = false,
  onDone,
}: {
  link: string;
  // "Send Jo this link."
  intro: string;
  // The field's label: "Invite link", "Reset link".
  label: string;
  // The share sheet's title.
  shareTitle: string;
  // The lines under the link, one paragraph each.
  footer: string[];
  // Move focus to Copy link on open (the reset dialog, UX §5).
  focusCopy?: boolean;
  onDone: () => void;
}) {
  const [fallback, setFallback] = useState(!canCopy());
  const [copied, setCopied] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);
  const uid = useId();

  useEffect(() => {
    if (!fallback) {
      if (focusCopy) copyRef.current?.focus();
      return;
    }
    fieldRef.current?.focus();
    fieldRef.current?.select();
  }, [fallback, focusCopy]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setFallback(true);
    }
  }

  const share = typeof navigator.share === 'function';

  // The scrolling body and the pinned footer of the dialog it sits in.
  return (
    <>
      <div className={BODY}>
        <p>{intro}</p>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-link`} className={LABEL}>
            {label}
          </label>
          <Input
            ref={fieldRef}
            id={`${uid}-link`}
            className="font-mono text-sm"
            value={link}
            readOnly
            onFocus={(e) => e.currentTarget.select()}
          />
          {fallback && <p className={NOTE}>{copyHint()}</p>}
        </div>
        {!fallback && (
          <div className="flex flex-wrap gap-2">
            {/* "Copied" takes the button's place at its width (spec §3.1). */}
            <Button ref={copyRef} type="button" onClick={() => void copy()}>
              <Reserve labels={{ idle: 'Copy link', copied: 'Copied' }} state={copied ? 'copied' : 'idle'} />
            </Button>
            {share && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void navigator.share({ title: shareTitle, url: link }).catch(() => {})}
              >
                Share…
              </Button>
            )}
          </div>
        )}
        <span role="status" aria-live="polite" className="sr-only">
          {copied ? 'Copied' : ''}
        </span>
        {footer.map((line) => (
          <p key={line} className={NOTE}>
            {line}
          </p>
        ))}
      </div>
      <div className={FOOT}>
        <Button type="button" onClick={onDone}>
          Done
        </Button>
      </div>
    </>
  );
}
