import { beforeEach, describe, expect, it, vi } from "vitest";

import { encryptMfaSecret, hashRecoveryCode } from "@/src/modules/auth/lib/mfa-crypto";
import { normalizeRecoveryCode } from "@/src/modules/auth/lib/recovery-codes";
import { totpCodeForStep, totpStepAt } from "@/src/modules/auth/lib/totp";

type CodeRow = { userId: string; codeHash: string; usedAt: Date | null; revokedAt: Date | null };

vi.hoisted(() => {
  process.env.MFA_ENCRYPTION_KEY = "test-mfa-key-".padEnd(40, "x");
});

const state = vi.hoisted(() => ({
  factor: null as null | {
    id: string;
    secretCiphertext: string;
    lastUsedStep: bigint | null;
    confirmedAt: Date | null;
  },
  codes: [] as CodeRow[],
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    userMfaFactor: {
      findFirst: vi.fn(async () => state.factor),
      updateMany: vi.fn(
        async ({ data, where }: { data: { lastUsedStep: bigint }; where: { id: string } }) => {
          const factor = state.factor;
          if (
            !factor ||
            factor.id !== where.id ||
            (factor.lastUsedStep != null && factor.lastUsedStep >= data.lastUsedStep)
          ) {
            return { count: 0 };
          }
          factor.lastUsedStep = data.lastUsedStep;
          return { count: 1 };
        },
      ),
    },
    userMfaRecoveryCode: {
      updateMany: vi.fn(
        async ({ where }: { where: { userId: string; codeHash: string } }) => {
          const row = state.codes.find(
            (code) =>
              code.userId === where.userId &&
              code.codeHash === where.codeHash &&
              code.usedAt === null &&
              code.revokedAt === null,
          );
          if (!row) {
            return { count: 0 };
          }
          row.usedAt = new Date();
          return { count: 1 };
        },
      ),
      count: vi.fn(
        async () =>
          state.codes.filter((code) => !code.usedAt && !code.revokedAt).length,
      ),
    },
  },
}));

vi.mock("@/src/modules/auth/services/auth-rate-limit", () => ({
  MFA_USER_RULE: { limit: 8, windowSeconds: 900 },
  isRateLimited: vi.fn(async () => false),
  recordRateLimitHit: vi.fn(async () => undefined),
  clearRateLimit: vi.fn(async () => undefined),
}));

const { verifySecondFactor } = await import("@/src/modules/auth/services/user-mfa");

const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

describe("verifySecondFactor", () => {
  beforeEach(() => {
    state.factor = {
      id: "f1",
      secretCiphertext: encryptMfaSecret(SECRET),
      lastUsedStep: null,
      confirmedAt: new Date(),
    };
    state.codes = ["abcde-fghjk", "mnpqr-stuvw"].map((code) => ({
      userId: "u1",
      codeHash: hashRecoveryCode(normalizeRecoveryCode(code)),
      usedAt: null,
      revokedAt: null,
    }));
  });

  it("accepts a current TOTP code once, then rejects the replay", async () => {
    const code = totpCodeForStep(SECRET, totpStepAt(Date.now()));
    expect(await verifySecondFactor({ userId: "u1", code })).toEqual({
      ok: true,
      method: "totp",
    });
    const replay = await verifySecondFactor({ userId: "u1", code });
    expect(replay.ok).toBe(false);
  });

  it("spends a recovery code exactly once", async () => {
    const first = await verifySecondFactor({ userId: "u1", code: "ABCDE FGHJK" });
    expect(first).toEqual({
      ok: true,
      method: "recovery_code",
      remainingRecoveryCodes: 1,
    });

    const second = await verifySecondFactor({ userId: "u1", code: "abcde-fghjk" });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.reason).toBe("invalid");
    }
  });

  it("rejects codes for users without an active factor", async () => {
    state.factor = null;
    const result = await verifySecondFactor({ userId: "u1", code: "123456" });
    expect(result).toMatchObject({ ok: false, reason: "not_enrolled" });
  });
});
