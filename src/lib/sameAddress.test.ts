import { describe, expect, it } from 'vitest';
import { sameAddress } from './sameAddress';

// SPEC-remove-tile §4.5 — when two app addresses are "the same" for the
// App Library's duplicate guard.
describe('sameAddress', () => {
  it.each([
    ['https://jf.x', 'https://jf.x', true],
    ['https://jf.x', 'https://jf.x/', true],
    ['HTTPS://JF.X/', 'https://jf.x', true],
    ['https://jf.x/app//', 'https://jf.x/app', true],
    ['  https://jf.x  ', 'https://jf.x', true],
    ['https://jf.x:443', 'https://jf.x', true],
    ['https://jf.x?a=1', 'https://jf.x/?a=1', true],
    ['https://jf.x#top', 'https://jf.x', true],
    ['http://jf.x', 'https://jf.x', false],
    ['https://jf.x/a', 'https://jf.x/b', false],
    ['https://jf.x/App', 'https://jf.x/app', false],
    ['https://jf.x?a=1', 'https://jf.x?a=2', false],
    ['https://jf.x:8443', 'https://jf.x', false],
    ['jf.local/', 'JF.LOCAL', true],
    // Non-special schemes: origin is "null", so the host must be in the key.
    ['smb://nas1/media', 'smb://nas2/media', false],
    ['smb://nas1/media/', 'smb://nas1/media', true],
    // No scheme reads as http://, as the address bar would.
    ['sonarr.lan:8989', 'radarr.lan:8989', false],
    ['Sonarr.lan:8989/', 'sonarr.lan:8989', true],
    ['sonarr.lan:8989', 'http://sonarr.lan:8989', true],
    ['sonarr.lan:8989', 'https://sonarr.lan:8989', false],
    ['', '', false],
    ['  ', 'https://jf.x', false],
  ])('%j vs %j → %s', (a, b, want) => {
    expect(sameAddress(a, b)).toBe(want);
    expect(sameAddress(b, a)).toBe(want);
  });
});
