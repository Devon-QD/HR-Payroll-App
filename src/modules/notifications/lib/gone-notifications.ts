/** A notification's subject, for the "is it still there?" check. Client-safe. */
export type NotificationRef = { notificationId: string; relatedType: string | null; relatedId: string | null };

/** Pure: which notifications point at something not in `available` (unknown types are kept). */
export function goneFromAvailability(refs: readonly NotificationRef[], available: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const gone: string[] = [];
  for (const ref of refs) {
    if (!ref.relatedType || !ref.relatedId) continue;
    const set = available.get(ref.relatedType);
    if (set && !set.has(ref.relatedId)) gone.push(ref.notificationId);
  }
  return gone;
}

