import type { User } from '../api';
import { IdentityDot } from '@/components/local/avatar';

// UX §5 — "◉ Maya ▾": the child recognises their own dashboard by it. The
// account trigger and its loading placeholder draw the same face, so the
// header doesn't shift when the menu's chunk lands (#869 review).
export function kidDisplayName(user: User): string {
  return user.displayName || user.name || 'Me';
}

export function KidTriggerFace({ user, testId }: { user: User; testId?: string }) {
  return (
    <>
      <IdentityDot color={user.avatarColor} testId={testId} />
      <span className="kid-menu-name max-w-32 truncate">{kidDisplayName(user)}</span>
      <span aria-hidden="true" className="kid-menu-caret">
        ▾
      </span>
    </>
  );
}
