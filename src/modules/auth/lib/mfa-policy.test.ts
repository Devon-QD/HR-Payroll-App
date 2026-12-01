import { afterEach, describe, expect, it, vi } from "vitest";

import {
  decryptMfaSecret,
  encryptMfaSecret,
  hashRecoveryCode,
  isMfaKeyConfigured,
} from "@/src/modules/auth/lib/mfa-crypto";
import {
  isMfaRequiredFor,
  isStepUpFresh,
  resolveMfaEnrolmentStatus,
} from "@/src/modules/auth/lib/mfa-policy";
import {
  generateRecoveryCodes,
  looksLikeRecoveryCode,
  normalizeRecoveryCode,
} from "@/src/modules/auth/lib/recovery-codes";

describe("MFA requirement", () => {
  it("is required for admin, HR and payroll roles", () => {
    for (const roleCode of [
      "SYSTEM_ADMINISTRATOR",
      "HR_ADMINISTRATOR",
      "PAYROLL_OFFICER",
      "BANK_EXPORT_OFFICER",
      "AUDITOR",
      "FINANCE_MANAGER",
    ]) {
      expect(isMfaRequiredFor({ roleCodes: [roleCode], permissions: [] })).toBe(true);
    }
  });

  it("follows privileged permissions on custom roles", () => {
    expect(
      isMfaRequiredFor({ roleCodes: ["CUSTOM"], permissions: ["payroll.view"] }),
    ).toBe(true);
    expect(
      isMfaRequiredFor({ roleCodes: ["CUSTOM"], permissions: ["audit.view"] }),
    ).toBe(true);
  });

  it("is optional for employees and plain leave approvers", () => {
    expect(
      isMfaRequiredFor({
        roleCodes: ["EMPLOYEE", "LEAVE_APPROVER"],
        permissions: [
          "notification.view_own",
          "people.profile.view_own",
          "leave.request",
          "leave.approve",
        ],
      }),
    ).toBe(false);
  });
});

describe("enrolment grace", () => {
  const now = new Date("2026-12-10T12:00:00Z");

  it("prompts during grace and blocks after it", () => {
    expect(
      resolveMfaEnrolmentStatus({ required: true, enrolled: false, graceStartedAt: null, now }),
    ).toBe("grace");
    expect(
      resolveMfaEnrolmentStatus({
        required: true,
        enrolled: false,
        graceStartedAt: new Date("2026-12-05T12:00:00Z"),
        graceDays: 7,
        now,
      }),
    ).toBe("grace");
    expect(
      resolveMfaEnrolmentStatus({
        required: true,
        enrolled: false,
        graceStartedAt: new Date("2026-12-01T12:00:00Z"),
        graceDays: 7,
        now,
      }),
    ).toBe("blocked");
    expect(
      resolveMfaEnrolmentStatus({ required: true, enrolled: true, graceStartedAt: null, now }),
    ).toBe("satisfied");
  });
});

describe("step-up freshness", () => {
  const now = new Date("2026-12-01T12:00:00Z");

  it("accepts a verification within 15 minutes only", () => {
    expect(isStepUpFresh(null, now)).toBe(false);
    expect(isStepUpFresh(new Date("2026-12-01T11:50:00Z"), now)).toBe(true);
    expect(isStepUpFresh(new Date("2026-12-01T11:45:00Z"), now)).toBe(true);
    expect(isStepUpFresh(new Date("2026-12-01T11:44:59Z"), now)).toBe(false);
    // Future timestamps (clock skew / tampering) are not trusted.
    expect(isStepUpFresh(new Date("2026-12-01T12:05:00Z"), now)).toBe(false);
  });
});

describe("MFA secret encryption", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("round-trips and never stores plaintext", () => {
    vi.stubEnv("MFA_ENCRYPTION_KEY", "k".repeat(40));
    const ciphertext = encryptMfaSecret("JBSWY3DPEHPK3PXP");
    expect(ciphertext.startsWith("mfa1:")).toBe(true);
    expect(ciphertext).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptMfaSecret(ciphertext)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("fails closed in production without MFA_ENCRYPTION_KEY", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MFA_ENCRYPTION_KEY", "");
    vi.stubEnv("AUTH_SECRET", "a-perfectly-long-auth-secret");
    expect(isMfaKeyConfigured()).toBe(false);
    expect(() => encryptMfaSecret("x")).toThrow(/MFA_ENCRYPTION_KEY/);
  });

  it("rejects a short production key", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MFA_ENCRYPTION_KEY", "too-short");
    expect(isMfaKeyConfigured()).toBe(false);
  });
});

describe("recovery codes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("issues 10 distinct, well-formed codes with keyed hashes", () => {
    vi.stubEnv("MFA_ENCRYPTION_KEY", "k".repeat(40));
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
      expect(looksLikeRecoveryCode(code.toUpperCase().replace("-", " "))).toBe(true);
    }
    const hash = hashRecoveryCode(normalizeRecoveryCode(codes[0]!));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(normalizeRecoveryCode(codes[0]!));
  });
});
