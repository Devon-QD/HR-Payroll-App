/**
 * Every new audit entry carries its organisation (database audit 2026-12-19,
 * M2). Many writes name only the user, so the shared Prisma client fills
 * `organizationId` from that user's organisation, or from the signed-in
 * session when no user is named. Writes that already give an organisation
 * are left exactly as they are. Old rows are never changed.
 *
 * No Prisma import here: the lookups are passed in, so this stays testable.
 */

type AuditData = Record<string, unknown>;

/** Both return null instead of failing (only framework signals may be thrown). */
export type AuditOrganizationLookups = {
  /** The user's organisation, or null when the user is not found. */
  userOrganization: (userId: string) => Promise<string | null>;
  /** The signed-in session's organisation; null outside a request. */
  sessionOrganization: () => Promise<string | null>;
};

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function auditUserId(data: AuditData): string | null {
  const direct = nonEmpty(data.userId);
  if (direct) return direct;
  const user = data.user as { connect?: { id?: unknown } } | null | undefined;
  return nonEmpty(user?.connect?.id);
}

export function auditDataHasOrganization(data: AuditData): boolean {
  return nonEmpty(data.organizationId) !== null || data.organization != null;
}

/** The audit data with its organisation added when it had none and one is known. */
export async function withAuditOrganization<T>(
  data: T,
  lookups: AuditOrganizationLookups,
): Promise<T> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  const record = data as AuditData;
  if (auditDataHasOrganization(record)) return data;

  // The lookups return null rather than fail, so an audit entry is never lost
  // because its organisation could not be found.
  const userId = auditUserId(record);
  let organizationId = userId ? await lookups.userOrganization(userId) : null;
  if (!organizationId) organizationId = await lookups.sessionOrganization();
  if (!organizationId) return data;

  // Relation-style data (user: { connect }) cannot mix with plain ids.
  const usesRelations = record.user != null;
  return (
    usesRelations
      ? { ...record, organization: { connect: { id: organizationId } } }
      : { ...record, organizationId }
  ) as T;
}

const USER_ORGANIZATION_CACHE_LIMIT = 5_000;

/**
 * Remembers each user's organisation for the life of the process (a user
 * never moves organisation), so audit writes inside a transaction rarely
 * need a second connection.
 */
export function cachedUserOrganization(
  load: (userId: string) => Promise<string | null>,
): (userId: string) => Promise<string | null> {
  const cache = new Map<string, string>();
  return async (userId: string) => {
    const known = cache.get(userId);
    if (known) return known;
    const organizationId = await load(userId);
    if (organizationId) {
      if (cache.size >= USER_ORGANIZATION_CACHE_LIMIT) cache.clear();
      cache.set(userId, organizationId);
    }
    return organizationId;
  };
}
