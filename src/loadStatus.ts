import type { LoadStatus, ServicesContextValue } from './services';

// #977 r2 — how a consumer reads the services load state. The provider always
// sets `status`; this only fills it in for a test double built before it
// existed (no status field): a list is ready, no list is still loading. Its
// own module, so tests that mock '../services' don't mock it away.
export function loadStatusOf(ctx: Pick<ServicesContextValue, 'items' | 'status'> | null | undefined): LoadStatus {
  if (ctx?.status) return ctx.status;
  return ctx?.items != null ? 'ready' : 'loading';
}
