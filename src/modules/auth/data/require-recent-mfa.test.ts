import { beforeEach, describe, expect, it, vi } from "vitest";

const current = vi.hoisted(() => ({
  user: null as null | { organizationId?: string; mfaEnrolled: boolean; sessionMfaVerifiedAt: Date | null },
  enforced: true,
}));

vi.mock("@/src/modules/auth/data/mfa-switch", () => ({
  isMfaEnforced: vi.fn(async () => current.enforced),
}));

vi.mock("@/src/modules/auth/data/get-current-user", () => ({
  getCurrentUser: vi.fn(async () => current.user),
}));

const { requireRecentMfa, stepUpRedirectForDownload } = await import(
  "@/src/modules/auth/data/require-recent-mfa"
);

describe("requireRecentMfa (step-up gate)", () => {
  const now = new Date("2026-12-01T12:00:00Z");

  beforeEach(() => {
    current.user = null;
    current.enforced = true;
  });

  it("passes without a code while the site has two-step verification switched off", async () => {
    current.enforced = false;
    current.user = { mfaEnrolled: false, sessionMfaVerifiedAt: null };
    expect(await requireRecentMfa({ now })).toEqual({ ok: true });
    current.user = { mfaEnrolled: true, sessionMfaVerifiedAt: null };
    expect(await requireRecentMfa({ now })).toEqual({ ok: true });
  });

  it("fails closed without a session", async () => {
    expect(await requireRecentMfa({ now })).toMatchObject({
      ok: false,
      reason: "not_signed_in",
    });
  });

  it("requires enrolment before sensitive actions", async () => {
    current.user = { mfaEnrolled: false, sessionMfaVerifiedAt: null };
    const result = await requireRecentMfa({ now, next: "/payroll/runs/1" });
    expect(result).toMatchObject({ ok: false, reason: "not_enrolled" });
    if (!result.ok) {
      expect(result.href).toBe("/account/security?next=%2Fpayroll%2Fruns%2F1");
    }
  });

  it("passes within 15 minutes of the last verification", async () => {
    current.user = {
      mfaEnrolled: true,
      sessionMfaVerifiedAt: new Date("2026-12-01T11:50:00Z"),
    };
    expect(await requireRecentMfa({ now })).toEqual({ ok: true });
  });

  it("asks to verify again after 15 minutes", async () => {
    current.user = {
      mfaEnrolled: true,
      sessionMfaVerifiedAt: new Date("2026-12-01T11:40:00Z"),
    };
    const result = await requireRecentMfa({ now, next: "/payroll" });
    expect(result).toMatchObject({ ok: false, reason: "stale" });
    if (!result.ok) {
      expect(result.href).toBe("/account/security/verify?next=%2Fpayroll");
    }
  });

  it("redirects bank-file downloads to the verify page on the browser's own host", async () => {
    current.user = { mfaEnrolled: true, sessionMfaVerifiedAt: null };
    // Behind the edge proxy the handler sees the container's internal origin.
    const response = await stepUpRedirectForDownload(
      new Request("https://0.0.0.0:3000/payroll/runs/r1/bank-export?x=1"),
    );
    expect(response?.status).toBe(303);
    expect(response?.headers.get("location")).toBe(
      "/account/security/verify?next=%2Fpayroll%2Fruns%2Fr1%2Fbank-export%3Fx%3D1",
    );
  });
});
