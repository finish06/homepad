// The repo is mirrored to a public GitHub repo, so internal addresses and
// personal details must not appear in any tracked file. The scan itself is
// scripts/ci/privacy-scan.mjs, which the CI web job also runs on every PR,
// whichever side changed (review of #959: an API-only PR skipped this suite).
// This suite runs it and proves each needle is found.
import { describe, it, expect } from 'vitest';
import { ALLOWED, hasMailbox, hits, localParts, NEEDLES, sha256, tracked } from '../../scripts/ci/privacy-scan.mjs';

describe('internal addresses and personal details stay out of tracked files', () => {
  it('git ls-files returns the tree', () => {
    expect(tracked().length).toBeGreaterThan(100);
  });

  it('each needle is found when present (self-test)', () => {
    const at = (name: string) => NEEDLES.find((n) => n.name === name)!.text!;
    const samples: Record<string, string> = {
      'internal cluster address': `curl http://${at('internal cluster address')}0.5/`,
      'personal domain': `https://jellyfin.kube.${at('personal domain')}`,
      // A stand-in with the same hash can't be written here, so the mailbox
      // matcher is checked on its parts below.
      'personal mailbox': '',
      'real mail provider': `someone${at('real mail provider')}`,
      'staging service address': `homepad-web.${at('staging service address')}`,
    };
    expect(Object.keys(samples).sort()).toEqual(NEEDLES.map((n) => n.name).sort());
    expect(hasMailbox("VALUES ('someone@example.com')")).toBe(false);
    expect(localParts('x Probe.Local-Part@example.com y').map(sha256)).toEqual([sha256('probe.local-part')]);
    for (const [name, sample] of Object.entries(samples)) {
      if (!sample) continue;
      // package.json stands in for any tracked, non-exempt file.
      expect(hits({ files: ['package.json'], read: () => Buffer.from(sample) })).toEqual([`package.json: ${name}`]);
    }
  });

  it('appear only in exempt or allowlisted files', () => {
    expect(hits().filter((f) => !ALLOWED.has(f))).toEqual([]);
  });

  it('every allowlisted file still needs its entry', () => {
    // A stale entry would let the text creep back into that file unnoticed.
    const found = new Set(hits());
    expect([...ALLOWED.keys()].filter((f) => !found.has(f))).toEqual([]);
  });
});
