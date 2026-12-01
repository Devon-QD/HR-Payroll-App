/**
 * AES-256-GCM encryption for TOTP shared secrets, plus the keyed hash used
 * for recovery codes. Ciphertext format: `mfa1:<base64(iv|tag|ciphertext)>`.
 *
 * Key: MFA_ENCRYPTION_KEY (min 32 characters). Fails closed in production
 * when unset — there is deliberately no fallback to AUTH_SECRET there.
 * Outside production a development key derived from AUTH_SECRET is used so
 * local setups and tests work without extra configuration.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";

export const MFA_CIPHER_PREFIX = "mfa1:";
export const MFA_ENCRYPTION_KEY_MIN_LENGTH = 32;

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

export class MfaKeyMissingError extends Error {
  constructor() {
    super(
      `MFA_ENCRYPTION_KEY is required in production (min ${MFA_ENCRYPTION_KEY_MIN_LENGTH} characters). Two-step verification is unavailable until it is set.`,
    );
    this.name = "MfaKeyMissingError";
  }
}

function resolveKeyMaterial(): string {
  const dedicated = process.env.MFA_ENCRYPTION_KEY?.trim();

  if (dedicated && dedicated.length >= MFA_ENCRYPTION_KEY_MIN_LENGTH) {
    return dedicated;
  }

  if (process.env.NODE_ENV === "production") {
    throw new MfaKeyMissingError();
  }

  const authSecret = process.env.AUTH_SECRET?.trim();

  if (authSecret && authSecret.length >= 16) {
    // Domain-separated so the dev key never equals the session HMAC key.
    return `mfa-dev-only:${authSecret}`;
  }

  throw new MfaKeyMissingError();
}

/** True when MFA secrets can be encrypted (key configured or non-production). */
export function isMfaKeyConfigured(): boolean {
  try {
    resolveKeyMaterial();
    return true;
  } catch {
    return false;
  }
}

function encryptionKey(): Buffer {
  return createHash("sha256")
    .update(`enc:${resolveKeyMaterial()}`, "utf8")
    .digest();
}

function hashKey(): Buffer {
  return createHash("sha256")
    .update(`hash:${resolveKeyMaterial()}`, "utf8")
    .digest();
}

export function encryptMfaSecret(plaintext: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `${MFA_CIPHER_PREFIX}${Buffer.concat([iv, tag, encrypted]).toString("base64")}`;
}

export function decryptMfaSecret(ciphertext: string): string {
  if (!ciphertext.startsWith(MFA_CIPHER_PREFIX)) {
    throw new Error("Unrecognised MFA secret format.");
  }

  const payload = Buffer.from(
    ciphertext.slice(MFA_CIPHER_PREFIX.length),
    "base64",
  );
  const iv = payload.subarray(0, IV_LENGTH);
  const tag = payload.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = payload.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, encryptionKey(), iv);
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    "utf8",
  );
}

/** Keyed digest for recovery codes (codes are never stored in clear). */
export function hashRecoveryCode(normalizedCode: string): string {
  return createHmac("sha256", hashKey())
    .update(normalizedCode, "utf8")
    .digest("hex");
}
