import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { dbOrDefault } from "@/src/lib/db-or-default";
import {
  SESSION_MAX_AGE_SECONDS,
  sessionExpiryFromNow,
} from "@/src/modules/auth/lib/session";

type DbClient = Prisma.TransactionClient | typeof prisma;

/** Don't write `lastSeenAt` more than once per this window per session. */
const LAST_SEEN_WRITE_INTERVAL_MS = 5 * 60 * 1000;

export type SessionRevokeReason =
  | "logout"
  | "logout_all"
  | "password_changed"
  | "password_reset"
  | "account_status_changed"
  | "roles_changed"
  | "admin_revoked"
  | "mfa_enrolled"
  | "mfa_reset";

export async function createUserSession(input: {
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  /** Set when the sign-in included a successful second-factor check. */
  mfaVerifiedAt?: Date | null;
}): Promise<{ sessionId: string; expiresAt: number }> {
  const expiresAt = sessionExpiryFromNow();
  const session = await prisma.userSession.create({
    data: {
      userId: input.userId,
      expiresAt: new Date(expiresAt * 1000),
      mfaVerifiedAt: input.mfaVerifiedAt ?? null,
      ipAddress: input.ipAddress?.slice(0, 64) ?? null,
      userAgent: input.userAgent?.slice(0, 512) ?? null,
    },
    select: { id: true },
  });

  return { sessionId: session.id, expiresAt };
}

export async function revokeUserSession(
  sessionId: string,
  reason: SessionRevokeReason,
  db: DbClient = prisma,
): Promise<void> {
  await db.userSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date(), revokeReason: reason },
  });
}

/**
 * End every live session for a user (optionally keeping the caller's own).
 * Use after password change/reset, suspension, or role changes so stale
 * cookies stop working immediately instead of after the 12 h expiry.
 */
export async function revokeAllUserSessions(
  userId: string,
  reason: SessionRevokeReason,
  options: { exceptSessionId?: string | null; db?: DbClient } = {},
): Promise<number> {
  const db = dbOrDefault(options.db);
  const result = await db.userSession.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(options.exceptSessionId
        ? { id: { not: options.exceptSessionId } }
        : {}),
    },
    data: { revokedAt: new Date(), revokeReason: reason },
  });

  return result.count;
}

/** Fire-and-forget activity stamp, throttled so reads stay read-only. */
export function touchUserSession(sessionId: string, lastSeenAt: Date): void {
  if (Date.now() - lastSeenAt.getTime() < LAST_SEEN_WRITE_INTERVAL_MS) {
    return;
  }

  void prisma.userSession
    .updateMany({
      where: {
        id: sessionId,
        lastSeenAt: { lt: new Date(Date.now() - LAST_SEEN_WRITE_INTERVAL_MS) },
      },
      data: { lastSeenAt: new Date() },
    })
    .catch(() => {
      // Activity stamps are best-effort.
    });
}

export async function listActiveUserSessions(userId: string) {
  return prisma.userSession.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: "desc" },
    take: 50,
    select: {
      id: true,
      createdAt: true,
      lastSeenAt: true,
      ipAddress: true,
      userAgent: true,
    },
  });
}

/** Housekeeping for the scheduled-jobs pass. */
export async function purgeStaleUserSessions(): Promise<number> {
  const cutoff = new Date(Date.now() - SESSION_MAX_AGE_SECONDS * 1000 * 14);
  const result = await prisma.userSession.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }],
    },
  });
  return result.count;
}
