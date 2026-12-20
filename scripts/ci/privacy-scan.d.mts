// Types for privacy-scan.mjs, for the vitest suite that imports it.
export type Needle = { name: string; text?: string; test?: (body: string) => boolean };
export const NEEDLES: ReadonlyArray<Needle>;
export const EXEMPT: Set<string>;
export const ALLOWED: Map<string, string>;
export function sha256(s: string): string;
export function localParts(body: string): string[];
export function hasMailbox(body: string): boolean;
export function tracked(root?: string): string[];
export function hits(opts?: { root?: string; needles?: ReadonlyArray<Needle>; files?: string[]; read?: (rel: string) => Buffer }): string[];
