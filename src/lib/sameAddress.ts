// Any fixed origin will do: only the path and query of the result are used.
const ROOT_RELATIVE_BASE = 'http://root-relative.invalid';

// The path without trailing slashes, then the query; never the fragment.
function pathAndQuery(u: URL): string {
  return `${u.pathname.replace(/\/+$/, '')}${u.search}`;
}

// SPEC-remove-tile §4.5 — are two app addresses the same app, for the App
// Library's duplicate guard? Same scheme, host and port (the URL parser
// lower-cases scheme and host and drops a default port), same path without
// trailing slashes, same query. The fragment never counts. Built from
// protocol + host, not `origin`, which is "null" for non-special schemes
// (smb://, ssh://) and would make every such host the same. An address with
// no scheme ("sonarr.lan:8989", which would parse as scheme "sonarr.lan:") is
// read as http://, as a browser's address bar would. One with no host after
// that, or that doesn't parse, compares as trimmed, lower-case text without
// trailing slashes. A root-relative path ("/grafana") is a path on the
// dashboard's own site, so it never gets "http://" put in front and is never
// read as a host: it is resolved against a fixed stand-in origin and keyed by
// the same path and query rules as a full URL, without the origin (so it can
// never equal a full URL's key, which starts with a scheme).
// It only decides whether the Library asks before adding; it never blocks.
export function addressKey(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const rootRelative = /^\/(?![/\\])/.test(s);
  try {
    if (rootRelative) {
      // Always starts with '/', so it never equals a text-compare key ('?a=1').
      const u = new URL(s, ROOT_RELATIVE_BASE);
      return `${u.pathname.replace(/\/+$/, '') || '/'}${u.search}`;
    }
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`);
    if (u.host) return `${u.protocol}//${u.host}${pathAndQuery(u)}`;
  } catch {
    // fall through to the text compare
  }
  return s.toLowerCase().replace(/\/+$/, '');
}

export function sameAddress(a: string, b: string): boolean {
  const ka = addressKey(a);
  return ka !== '' && ka === addressKey(b);
}
