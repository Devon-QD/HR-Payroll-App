/**
 * Browser storage for collection screens. Every read and write is guarded:
 * storage can be unavailable (private mode, blocked site data) and the list
 * must still work without it.
 *
 * - density:      localStorage, per signed-in user
 * - saved views:  localStorage, per user and list
 * - scroll:       sessionStorage, per list URL (restored on return)
 * - list context: sessionStorage, per list URL — ordered record paths for
 *                 previous / next record navigation
 */

const PREFIX = "qnxus.collection";

export const MAX_CONTEXT_AGE_MS = 1000 * 60 * 60 * 4;
export const MAX_SCROLL_AGE_MS = 1000 * 60 * 30;

type StorageKind = "local" | "session";

function storage(kind: StorageKind): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readJson<T>(kind: StorageKind, key: string): T | null {
  try {
    const raw = storage(kind)?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(kind: StorageKind, key: string, value: unknown): void {
  try {
    storage(kind)?.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or blocked storage: the preference just isn't remembered.
  }
}

export function removeKey(kind: StorageKind, key: string): void {
  try {
    storage(kind)?.removeItem(key);
  } catch {
    // ignore
  }
}

export function densityKey(userId: string | null | undefined): string {
  return `${PREFIX}.density:${userId ?? "anonymous"}`;
}

export function savedViewsKey(
  userId: string | null | undefined,
  listId: string,
): string {
  return `${PREFIX}.views:${userId ?? "anonymous"}:${listId}`;
}

export function scrollKey(listHref: string): string {
  return `${PREFIX}.scroll:${listHref}`;
}

export function listContextKey(listHref: string): string {
  return `${PREFIX}.context:${listHref}`;
}

/** The list a record was opened from, kept while moving between its tabs. */
export const ACTIVE_RECORD_KEY = `${PREFIX}.active-record`;

export type StoredScroll = { y: number; at: number };
export type StoredListContext = { paths: string[]; at: number };
export type ActiveRecordContext = { recordPath: string; from: string; at: number };
