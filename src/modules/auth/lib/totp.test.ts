import { describe, expect, it } from "vitest";

import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateTotpSecret,
  totpCodeForStep,
  totpStepAt,
  verifyTotp,
} from "@/src/modules/auth/lib/totp";

// RFC 6238 Appendix B test secret ("12345678901234567890", SHA-1).
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP", () => {
  it("matches the RFC 6238 SHA-1 test vectors (last 6 digits)", () => {
    expect(totpCodeForStep(RFC_SECRET, totpStepAt(59_000))).toBe("287082");
    expect(totpCodeForStep(RFC_SECRET, totpStepAt(1_111_111_109_000))).toBe(
      "081804",
    );
    expect(totpCodeForStep(RFC_SECRET, totpStepAt(2_000_000_000_000))).toBe(
      "279037",
    );
  });

  it("round-trips base32 and generates 160-bit secrets", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
  });

  it("accepts codes within ±1 step and rejects older/newer ones", () => {
    const now = 1_700_000_000_000;
    const step = totpStepAt(now);
    const code = (offset: number) => totpCodeForStep(RFC_SECRET, step + offset);

    expect(verifyTotp({ secretBase32: RFC_SECRET, code: code(0), nowMs: now })).toEqual({
      ok: true,
      step,
    });
    expect(verifyTotp({ secretBase32: RFC_SECRET, code: code(-1), nowMs: now }).ok).toBe(true);
    expect(verifyTotp({ secretBase32: RFC_SECRET, code: code(1), nowMs: now }).ok).toBe(true);
    expect(verifyTotp({ secretBase32: RFC_SECRET, code: code(-2), nowMs: now })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(verifyTotp({ secretBase32: RFC_SECRET, code: code(2), nowMs: now }).ok).toBe(false);
    expect(
      verifyTotp({ secretBase32: RFC_SECRET, code: code(-1), nowMs: now, window: 0 }).ok,
    ).toBe(false);
  });

  it("rejects a code that was already used (replay)", () => {
    const now = 1_700_000_000_000;
    const step = totpStepAt(now);
    const code = totpCodeForStep(RFC_SECRET, step);

    expect(
      verifyTotp({ secretBase32: RFC_SECRET, code, nowMs: now, lastUsedStep: step }),
    ).toEqual({ ok: false, reason: "replay" });
    expect(
      verifyTotp({ secretBase32: RFC_SECRET, code, nowMs: now, lastUsedStep: step - 1 }).ok,
    ).toBe(true);
  });

  it("rejects malformed input", () => {
    expect(verifyTotp({ secretBase32: RFC_SECRET, code: "12ab56" })).toEqual({
      ok: false,
      reason: "format",
    });
    expect(verifyTotp({ secretBase32: RFC_SECRET, code: "1234567" }).ok).toBe(false);
  });

  it("builds an otpauth URI for authenticator apps", () => {
    const uri = buildOtpAuthUri({
      secretBase32: "JBSWY3DPEHPK3PXP",
      accountName: "jane@example.org",
      issuer: "Acme HR",
    });
    expect(uri).toMatch(/^otpauth:\/\/totp\/Acme%20HR%3Ajane%40example\.org\?/);
    expect(uri).toContain("secret=JBSWY3DPEHPK3PXP");
    expect(uri).toContain("period=30");
  });
});
