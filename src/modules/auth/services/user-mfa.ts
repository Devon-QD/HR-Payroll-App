/**
 * Two-step verification persistence: enrolment, verification (TOTP with
 * replay protection, single-use recovery codes), step-up stamping and
 * administrator reset. Factors and codes are revoked, never deleted.
 */

import {
  UserMfaFactorStatus,
  type Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  decryptMfaSecret,
  encryptMfaSecret,
  hashRecoveryCode,
} from "@/src/modules/auth/lib/mfa-crypto";
import {
  generateRecoveryCodes,
  looksLikeRecoveryCode,
  normalizeRecoveryCode,
} from "@/src/modules/auth/lib/recovery-codes";
import {
  generateTotpSecret,
  normalizeTotpCode,
  verifyTotp,
} from "@/src/modules/auth/lib/totp";
import {
  isRateLimited,
  MFA_USER_RULE,
  recordRateLimitHit,
  clearRateLimit,
} from "@/src/modules/auth/services/auth-rate-limit";
import { revokeAllUserSessions } from "@/src/modules/auth/services/user-sessions";

type DbClient = Prisma.TransactionClient | typeof prisma;

const LIVE_STATUSES = [
  UserMfaFactorStatus.PENDING,
  UserMfaFactorStatus.ACTIVE,
];

export async function getActiveMfaFactor(userId: string, db: DbClient = prisma) {
  return db.userMfaFactor.findFirst({
    where: { userId, status: UserMfaFactorStatus.ACTIVE },
    select: {
      id: true,
      secretCiphertext: true,
      lastUsedStep: true,
      confirmedAt: true,
    },
  });
}

export async function hasActiveMfa(userId: string): Promise<boolean> {
  return (await getActiveMfaFactor(userId)) != null;
}

export async function countRemainingRecoveryCodes(
  userId: string,
): Promise<number> {
  return prisma.userMfaRecoveryCode.count({
    where: { userId, usedAt: null, revokedAt: null },
  });
}

/**
 * Start (or restart) authenticator enrolment. Returns the new plaintext
 * secret for the QR code; only the encrypted form is stored.
 */
export async function beginTotpEnrolment(
  userId: string,
): Promise<{ ok: true; secret: string } | { ok: false; message: string }> {
  if (await hasActiveMfa(userId)) {
    return {
      ok: false,
      message:
        "Two-step verification is already on. Ask an administrator to reset it if you lost your device.",
    };
  }

  const secret = generateTotpSecret();
  const secretCiphertext = encryptMfaSecret(secret);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.userMfaFactor.updateMany({
      where: { userId, status: UserMfaFactorStatus.PENDING },
      data: {
        status: UserMfaFactorStatus.REVOKED,
        revokedAt: now,
        revokeReason: "enrolment_restarted",
      },
    });
    await tx.userMfaFactor.create({
      data: { userId, secretCiphertext, status: UserMfaFactorStatus.PENDING },
    });
  });

  return { ok: true, secret };
}

/** Pending secret (decrypted) so the setup page can re-render its QR code. */
export async function getPendingTotpSecret(
  userId: string,
): Promise<string | null> {
  const pending = await prisma.userMfaFactor.findFirst({
    where: { userId, status: UserMfaFactorStatus.PENDING },
    orderBy: { createdAt: "desc" },
    select: { secretCiphertext: true },
  });

  return pending ? decryptMfaSecret(pending.secretCiphertext) : null;
}

async function issueRecoveryCodes(
  tx: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<string[]> {
  await tx.userMfaRecoveryCode.updateMany({
    where: { userId, usedAt: null, revokedAt: null },
    data: { revokedAt: now },
  });

  const codes = generateRecoveryCodes();
  await tx.userMfaRecoveryCode.createMany({
    data: codes.map((code) => ({
      userId,
      codeHash: hashRecoveryCode(normalizeRecoveryCode(code)),
    })),
  });

  return codes;
}

/**
 * Confirm enrolment with the first code from the app. Activates the factor,
 * issues 10 recovery codes, marks this session verified, and signs the user
 * out everywhere else (those sessions never passed a second factor).
 */
export async function confirmTotpEnrolment(input: {
  userId: string;
  code: string;
  sessionId: string | null;
}): Promise<
  { ok: true; recoveryCodes: string[] } | { ok: false; message: string }
> {
  const pending = await prisma.userMfaFactor.findFirst({
    where: { userId: input.userId, status: UserMfaFactorStatus.PENDING },
    orderBy: { createdAt: "desc" },
    select: { id: true, secretCiphertext: true },
  });

  if (!pending) {
    return { ok: false, message: "Start setup again to get a new QR code." };
  }

  const result = verifyTotp({
    secretBase32: decryptMfaSecret(pending.secretCiphertext),
    code: input.code,
  });

  if (!result.ok) {
    return {
      ok: false,
      message:
        result.reason === "format"
          ? "Enter the 6-digit code from your authenticator app."
          : "That code didn't match. Check the time on your phone and try the newest code.",
    };
  }

  const now = new Date();

  const recoveryCodes = await prisma.$transaction(async (tx) => {
    const activated = await tx.userMfaFactor.updateMany({
      where: { id: pending.id, status: UserMfaFactorStatus.PENDING },
      data: {
        status: UserMfaFactorStatus.ACTIVE,
        confirmedAt: now,
        lastUsedStep: BigInt(result.step),
        lastUsedAt: now,
      },
    });

    if (activated.count !== 1) {
      throw new Error("Setup changed in another window. Start again.");
    }

    const codes = await issueRecoveryCodes(tx, input.userId, now);

    if (input.sessionId) {
      await tx.userSession.updateMany({
        where: { id: input.sessionId, userId: input.userId },
        data: { mfaVerifiedAt: now },
      });
    }

    await revokeAllUserSessions(input.userId, "mfa_enrolled", {
      exceptSessionId: input.sessionId,
      db: tx,
    });

    return codes;
  });

  return { ok: true, recoveryCodes };
}

export type SecondFactorResult =
  | { ok: true; method: "totp" | "recovery_code"; remainingRecoveryCodes?: number }
  | { ok: false; message: string; reason: "rate_limited" | "invalid" | "not_enrolled" };

const INVALID_CODE_MESSAGE =
  "That code didn't work. Use the newest code from your authenticator app, or one of your recovery codes.";

/**
 * Check a TOTP or recovery code for an enrolled user. TOTP codes are
 * single-use (replay-protected); recovery codes are consumed atomically.
 * Rate limited per user.
 */
export async function verifySecondFactor(input: {
  userId: string;
  code: string;
}): Promise<SecondFactorResult> {
  const rateKey = `mfa:user:${input.userId}`;

  if (await isRateLimited([{ key: rateKey, rule: MFA_USER_RULE }])) {
    return {
      ok: false,
      reason: "rate_limited",
      message: "Too many attempts. Wait 15 minutes and try again.",
    };
  }

  const factor = await getActiveMfaFactor(input.userId);

  if (!factor) {
    return {
      ok: false,
      reason: "not_enrolled",
      message: "Two-step verification is not set up for this account.",
    };
  }

  const trimmed = input.code.trim();

  if (/^\d{6}$/.test(normalizeTotpCode(trimmed))) {
    const result = verifyTotp({
      secretBase32: decryptMfaSecret(factor.secretCiphertext),
      code: trimmed,
      lastUsedStep:
        factor.lastUsedStep != null ? Number(factor.lastUsedStep) : null,
    });

    if (result.ok) {
      // Compare-and-set so two parallel submissions of one code can't both pass.
      const claimed = await prisma.userMfaFactor.updateMany({
        where: {
          id: factor.id,
          status: UserMfaFactorStatus.ACTIVE,
          OR: [
            { lastUsedStep: null },
            { lastUsedStep: { lt: BigInt(result.step) } },
          ],
        },
        data: { lastUsedStep: BigInt(result.step), lastUsedAt: new Date() },
      });

      if (claimed.count === 1) {
        await clearRateLimit(rateKey);
        return { ok: true, method: "totp" };
      }
    }
  } else if (looksLikeRecoveryCode(trimmed)) {
    const used = await prisma.userMfaRecoveryCode.updateMany({
      where: {
        userId: input.userId,
        codeHash: hashRecoveryCode(normalizeRecoveryCode(trimmed)),
        usedAt: null,
        revokedAt: null,
      },
      data: { usedAt: new Date() },
    });

    if (used.count === 1) {
      await clearRateLimit(rateKey);
      return {
        ok: true,
        method: "recovery_code",
        remainingRecoveryCodes: await countRemainingRecoveryCodes(input.userId),
      };
    }
  }

  await recordRateLimitHit(rateKey, MFA_USER_RULE);
  return { ok: false, reason: "invalid", message: INVALID_CODE_MESSAGE };
}

export async function markSessionMfaVerified(
  sessionId: string,
  userId: string,
  at: Date = new Date(),
): Promise<void> {
  await prisma.userSession.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { mfaVerifiedAt: at },
  });
}

export async function regenerateRecoveryCodes(
  userId: string,
): Promise<string[]> {
  return prisma.$transaction((tx) =>
    issueRecoveryCodes(tx, userId, new Date()),
  );
}

/**
 * Turn MFA off for `userId` (administrator reset or the user's own opt-out).
 * Revokes live factors and unused recovery codes and signs the user out
 * everywhere. Caller records the audit event.
 */
export async function revokeUserMfa(input: {
  userId: string;
  revokedByUserId: string;
  reason: string;
  db?: DbClient;
}): Promise<{ factorsRevoked: number; sessionsRevoked: number }> {
  const run = async (tx: DbClient) => {
    const now = new Date();
    const factors = await tx.userMfaFactor.updateMany({
      where: { userId: input.userId, status: { in: LIVE_STATUSES } },
      data: {
        status: UserMfaFactorStatus.REVOKED,
        revokedAt: now,
        revokeReason: input.reason.slice(0, 500),
        revokedByUserId: input.revokedByUserId,
      },
    });
    await tx.userMfaRecoveryCode.updateMany({
      where: { userId: input.userId, usedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    const sessionsRevoked = await revokeAllUserSessions(
      input.userId,
      "mfa_reset",
      { db: tx },
    );

    return { factorsRevoked: factors.count, sessionsRevoked };
  };

  return input.db ? run(input.db) : prisma.$transaction((tx) => run(tx));
}

/** Start the enrolment grace clock the first time a required user is prompted. */
export async function startMfaGraceIfUnset(userId: string): Promise<void> {
  await prisma.user.updateMany({
    where: { id: userId, mfaGraceStartedAt: null },
    data: { mfaGraceStartedAt: new Date() },
  });
}
