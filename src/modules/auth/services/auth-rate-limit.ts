import { prisma } from "@/lib/prisma";

export type RateLimitRule = {
  /** Hits allowed inside one window before the key is blocked. */
  limit: number;
  windowSeconds: number;
};

export const LOGIN_IP_RULE: RateLimitRule = { limit: 30, windowSeconds: 15 * 60 };
export const LOGIN_EMAIL_RULE: RateLimitRule = { limit: 10, windowSeconds: 15 * 60 };
export const RESET_IP_RULE: RateLimitRule = { limit: 10, windowSeconds: 60 * 60 };
export const RESET_EMAIL_RULE: RateLimitRule = { limit: 3, windowSeconds: 60 * 60 };
/** Second-factor guesses per user (sign-in step and step-up share it). */
export const MFA_USER_RULE: RateLimitRule = { limit: 8, windowSeconds: 15 * 60 };

/** True when any key has already used its allowance in the current window. */
export async function isRateLimited(
  entries: Array<{ key: string; rule: RateLimitRule }>,
): Promise<boolean> {
  if (entries.length === 0) {
    return false;
  }

  try {
    const rows = await prisma.authRateLimit.findMany({
      where: { key: { in: entries.map((entry) => entry.key) } },
      select: { key: true, count: true, windowStart: true },
    });

    return rows.some((row) => {
      const rule = entries.find((entry) => entry.key === row.key)?.rule;
      if (!rule) {
        return false;
      }
      const windowOpen =
        row.windowStart.getTime() + rule.windowSeconds * 1000 > Date.now();
      return windowOpen && row.count >= rule.limit;
    });
  } catch (error) {
    // Fail open: throttling must never take sign-in down with it.
    console.error("Rate limit lookup failed:", error);
    return false;
  }
}

/**
 * Atomic fixed-window increment shared by every app process. Starts a fresh
 * window when the previous one has elapsed.
 */
export async function recordRateLimitHit(
  key: string,
  rule: RateLimitRule,
): Promise<void> {
  try {
    await prisma.$executeRaw`
      INSERT INTO "core"."auth_rate_limits" ("key", "count", "windowStart", "updatedAt")
      VALUES (${key}, 1, now(), now())
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "auth_rate_limits"."windowStart" < now() - make_interval(secs => ${rule.windowSeconds})
          THEN 1 ELSE "auth_rate_limits"."count" + 1 END,
        "windowStart" = CASE
          WHEN "auth_rate_limits"."windowStart" < now() - make_interval(secs => ${rule.windowSeconds})
          THEN now() ELSE "auth_rate_limits"."windowStart" END,
        "updatedAt" = now()
    `;
  } catch (error) {
    console.error("Rate limit update failed:", error);
  }
}

export async function clearRateLimit(key: string): Promise<void> {
  try {
    await prisma.authRateLimit.deleteMany({ where: { key } });
  } catch {
    // Best-effort.
  }
}

export async function purgeExpiredRateLimits(): Promise<number> {
  const result = await prisma.authRateLimit.deleteMany({
    where: { updatedAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  });
  return result.count;
}
