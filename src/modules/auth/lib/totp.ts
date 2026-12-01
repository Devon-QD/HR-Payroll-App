/**
 * RFC 6238 TOTP (HMAC-SHA1, 6 digits, 30-second steps) — the defaults every
 * mainstream authenticator app uses. Pure Node crypto, no dependencies.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accept the previous and next step to absorb phone clock drift (±30 s). */
export const TOTP_DEFAULT_WINDOW = 1;
const SECRET_BYTES = 20;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const character of cleaned) {
    const index = BASE32_ALPHABET.indexOf(character);

    if (index === -1) {
      throw new Error("Invalid base32 character in TOTP secret.");
    }

    value = (value << 5) | index;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/** New random 160-bit secret, base32 encoded (what the QR code carries). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(SECRET_BYTES));
}

export function totpStepAt(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
}

/** HOTP value for one time-step (RFC 4226 dynamic truncation). */
export function totpCodeForStep(secretBase32: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32Decode(secretBase32))
    .update(counter)
    .digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff);

  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

export function normalizeTotpCode(input: string): string {
  return input.replace(/[\s-]/g, "");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type TotpVerifyResult =
  | { ok: true; step: number }
  | { ok: false; reason: "format" | "invalid" | "replay" };

/**
 * Verify a code within ±`window` steps of `nowMs`. Codes at or below
 * `lastUsedStep` are rejected as replays, so a code works at most once.
 */
export function verifyTotp(input: {
  secretBase32: string;
  code: string;
  nowMs?: number;
  window?: number;
  lastUsedStep?: number | null;
}): TotpVerifyResult {
  const code = normalizeTotpCode(input.code);

  if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(code)) {
    return { ok: false, reason: "format" };
  }

  const current = totpStepAt(input.nowMs ?? Date.now());
  const window = Math.max(0, input.window ?? TOTP_DEFAULT_WINDOW);
  let matchedStep: number | null = null;

  // Check every candidate (no early exit) to keep timing uniform.
  for (let offset = -window; offset <= window; offset += 1) {
    const step = current + offset;
    if (step < 0) {
      continue;
    }
    if (safeEqual(totpCodeForStep(input.secretBase32, step), code)) {
      matchedStep = matchedStep ?? step;
    }
  }

  if (matchedStep == null) {
    return { ok: false, reason: "invalid" };
  }

  if (input.lastUsedStep != null && matchedStep <= input.lastUsedStep) {
    return { ok: false, reason: "replay" };
  }

  return { ok: true, step: matchedStep };
}

/** `otpauth://` URI for authenticator apps (rendered as a QR code). */
export function buildOtpAuthUri(input: {
  secretBase32: string;
  accountName: string;
  issuer: string;
}): string {
  const issuer = input.issuer.trim() || "HR Payroll";
  const label = encodeURIComponent(`${issuer}:${input.accountName}`);
  const params = new URLSearchParams({
    secret: input.secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });

  return `otpauth://totp/${label}?${params.toString()}`;
}

/** Group a secret in blocks of four for manual entry. */
export function formatSecretForDisplay(secretBase32: string): string {
  return secretBase32.replace(/(.{4})/g, "$1 ").trim();
}
