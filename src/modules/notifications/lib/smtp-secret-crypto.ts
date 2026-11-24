/**
 * AES-256-GCM encryption for SMTP passwords stored in DomainSetting JSON.
 * Ciphertext is version-prefixed: `v1:<base64url(iv|tag|ciphertext)>`.
 *
 * Key resolution: SMTP_ENCRYPTION_KEY → AUTH_SECRET.
 * Legacy plaintext values decrypt as-is until re-saved.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

export const SMTP_SECRET_CIPHER_PREFIX = "v1:";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function resolveEncryptionKeyMaterial(): string {
  const dedicated = process.env.SMTP_ENCRYPTION_KEY?.trim();
  if (dedicated && dedicated.length >= 16) {
    return dedicated;
  }

  const authSecret = process.env.AUTH_SECRET?.trim();
  if (authSecret && authSecret.length >= 16) {
    return authSecret;
  }

  throw new Error(
    "SMTP password encryption requires SMTP_ENCRYPTION_KEY or AUTH_SECRET (min 16 characters).",
  );
}

function deriveKey(): Buffer {
  return createHash("sha256")
    .update(resolveEncryptionKeyMaterial(), "utf8")
    .digest();
}

export function isEncryptedSmtpSecret(
  value: string | null | undefined,
): boolean {
  return typeof value === "string" && value.startsWith(SMTP_SECRET_CIPHER_PREFIX);
}

export function encryptSmtpSecret(
  plaintext: string | null | undefined,
): string | null {
  if (plaintext == null) {
    return null;
  }
  const trimmed = plaintext.trim();
  if (!trimmed) {
    return null;
  }
  if (isEncryptedSmtpSecret(trimmed)) {
    return trimmed;
  }

  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, deriveKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(trimmed, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, tag, encrypted]);
  return `${SMTP_SECRET_CIPHER_PREFIX}${payload.toString("base64url")}`;
}

export function decryptSmtpSecret(
  stored: string | null | undefined,
): string | null {
  if (stored == null) {
    return null;
  }
  const trimmed = stored.trim();
  if (!trimmed) {
    return null;
  }
  if (!isEncryptedSmtpSecret(trimmed)) {
    return trimmed;
  }

  const encoded = trimmed.slice(SMTP_SECRET_CIPHER_PREFIX.length);
  const payload = Buffer.from(encoded, "base64url");
  if (payload.length <= IV_LENGTH + TAG_LENGTH) {
    throw new Error("Invalid encrypted SMTP secret payload.");
  }

  const iv = payload.subarray(0, IV_LENGTH);
  const tag = payload.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const data = payload.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, deriveKey(), iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString("utf8");
}
