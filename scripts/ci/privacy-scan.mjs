#!/usr/bin/env node
// The repo is mirrored to a public GitHub repo, so internal addresses and
// personal details must not appear in any tracked file. Real addresses live in
// docs/environments.local.md, which is gitignored (*.local.md). Tests and docs
// use placeholders: user@example.com, *.home.arpa, "the staging web service".
//
// One scan, two callers: tests/infra/no-internal-cluster-address.test.ts
// (with its self-tests), and the CI web job, which runs this file on every PR
// whichever side changed, so an API-only PR is scanned too (review of #959).
// No dependencies: it runs before npm ci.
//
//   node scripts/ci/privacy-scan.mjs     # exit 1 and list hits, else exit 0
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The owner's mailbox is held here by its SHA-256 only, so this file doesn't
// publish what it guards: the local part of every address in a file is hashed
// and compared.
const MAILBOX_SHA256 = '469ecfca93e6fe57783914d24b79dc8642967aaf5866e1cb4746aef333bd25a6';
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const ADDRESS = /([A-Za-z0-9._%+-]+)@/g;
export const localParts = (body) => [...body.matchAll(ADDRESS)].map((m) => m[1].toLowerCase());
export const hasMailbox = (body) => localParts(body).some((l) => sha256(l) === MAILBOX_SHA256);

// Each text needle is built from parts so this file does not match itself.
export const NEEDLES = [
  { name: 'internal cluster address', text: ['10', '17', ''].join('.') },
  // The owner's own domain: internal hosts (Gitea, registry, apps) and mail
  // live under it (#947).
  { name: 'personal domain', text: ['calebdunn', 'tech'].join('.') },
  { name: 'personal mailbox', test: hasMailbox },
  { name: 'real mail provider', text: ['@gmail', 'com'].join('.') },
  // The staging web service's in-cluster name (#947).
  { name: 'staging service address', text: ['homepad-staging', 'svc'].join('.') },
];

// History or generated files that are never rewritten.
export const EXEMPT = new Set([
  'CHANGELOG.md', // release history, kept as written
  'package-lock.json', // only version strings that happen to contain the digits
]);

// "file: needle name" for files that still carry a needle, each with the
// reason it stays for now. The to-do list: clear an entry by removing the
// text, then delete it here.
export const ALLOWED = new Map([]);

export function tracked(root = process.cwd()) {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
}

export function hits({ root = process.cwd(), needles = NEEDLES, files = tracked(root), read = (rel) => readFileSync(resolve(root, rel)) } = {}) {
  const out = [];
  for (const rel of files) {
    const base = rel.split('/').pop() ?? rel;
    if (EXEMPT.has(rel) || EXEMPT.has(base)) continue;
    let body;
    try {
      if (!lstatSync(resolve(root, rel)).isFile()) continue;
      body = read(rel);
    } catch {
      continue; // deleted in the working tree
    }
    const text = needles.some((n) => n.test) ? body.toString('utf8') : '';
    for (const n of needles) if (n.text ? body.includes(n.text) : n.test(text)) out.push(`${rel}: ${n.name}`);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const found = hits().filter((f) => !ALLOWED.has(f));
  if (found.length) {
    console.error('Internal addresses or personal details in tracked files (the repo is mirrored publicly):');
    for (const f of found) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log('privacy scan: clean');
}
