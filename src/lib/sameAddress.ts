// SPEC-remove-tile §4.5 — are two app addresses the same app, for the App
// Library's duplicate guard? Same scheme, host and port (the URL parser
// lower-cases scheme and host and drops a default port), same path without
// trailing slashes, same query. The fragment never counts. Built from
// protocol + host, not `origin`, which is "null" for non-special schemes
// (smb://, ssh://) and would make every such host the same. An address with
// no scheme ("sonarr.lan:8989", which would parse as scheme "sonarr.lan:") is
// read as http://, as a browser's address bar would. One with no host after
// that, or that doesn't parse, compares as trimmed, lower-case text without
// trailing slashes.
// It only decides whether the Library asks before adding; it never blocks.
export function addressKey(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`);
    if (u.host) return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    // fall through to the text compare
  }
  return s.toLowerCase().replace(/\/+$/, '');
}

export function sameAddress(a: string, b: string): boolean {
  const ka = addressKey(a);
  return ka !== '' && ka === addressKey(b);
}
