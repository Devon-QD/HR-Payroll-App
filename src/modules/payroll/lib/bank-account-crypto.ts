/**
 * App-level AES-256-GCM encryption for bank account numbers at rest.
 * Ciphertext is version-prefixed: `v1:<base64(iv|tag|ciphertext)>`.
 *
 * Key resolution: BANK_ACCOUNT_ENCRYPTION_KEY → AUTH_SECRET.
 * Legacy plaintext values decrypt as-is (pass-through) until migrated.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const BANK_ACCOUNT_CIPHER_PREFIX = "v1:";

export const BANK_ACCOUNT_DECRYPT_ERROR =
  "Bank account number could not be decrypted. Re-enter the account number before preparing payments or an ACH file.";

const MASKED_ACCOUNT_DISPLAY = /^•+\d{0,4}$/;

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/**
 * The bank key material. Also the root of the identity-number key
 * (src/modules/hr/lib/identity-crypto.ts derives its own key from it), so
 * changing BANK_ACCOUNT_ENCRYPTION_KEY re-keys both.
 */
export function resolveEncryptionKeyMaterial(): string {
  const dedicated = process.env.BANK_ACCOUNT_ENCRYPTION_KEY?.trim();
  if (dedicated && dedicated.length >= 16) {
    return dedicated;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "BANK_ACCOUNT_ENCRYPTION_KEY is required in production (min 16 characters). Do not rely on AUTH_SECRET for bank encryption.",
    );
  }

  const authSecret = process.env.AUTH_SECRET?.trim();
  if (authSecret && authSecret.length >= 16) {
    return authSecret;
  }
  throw new Error(
    "Bank account encryption requires BANK_ACCOUNT_ENCRYPTION_KEY or AUTH_SECRET (min 16 characters).",
  );
}

function deriveKey(): Buffer {
  return createHash("sha256").update(resolveEncryptionKeyMaterial(), "utf8").digest();
}

export function isEncryptedAccountNumber(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(BANK_ACCOUNT_CIPHER_PREFIX);
}

/** Display form `••••1234`. Not a real account number. */
export function isMaskedAccountDisplay(
  value: string | null | undefined,
): boolean {
  return MASKED_ACCOUNT_DISPLAY.test(value?.trim() ?? "");
}

export class BankAccountDecryptError extends Error {
  constructor() {
    super(BANK_ACCOUNT_DECRYPT_ERROR);
    this.name = "BankAccountDecryptError";
  }
}

/**
 * Encrypt a plaintext account number. Empty/null inputs return null.
 * Idempotent: already-encrypted values are returned unchanged.
 */
export function encryptAccountNumber(
  plaintext: string | null | undefined,
): string | null {
  if (plaintext == null) {
    return null;
  }
  const trimmed = plaintext.trim();
  if (!trimmed) {
    return null;
  }
  if (isEncryptedAccountNumber(trimmed)) {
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
  return `${BANK_ACCOUNT_CIPHER_PREFIX}${payload.toString("base64url")}`;
}

/**
 * Decrypt a stored value. Legacy plaintext (no version prefix) is returned as-is.
 */
export function decryptAccountNumber(
  stored: string | null | undefined,
): string | null {
  if (stored == null) {
    return null;
  }
  const trimmed = stored.trim();
  if (!trimmed) {
    return null;
  }
  if (!isEncryptedAccountNumber(trimmed)) {
    return trimmed;
  }

  const encoded = trimmed.slice(BANK_ACCOUNT_CIPHER_PREFIX.length);
  const payload = Buffer.from(encoded, "base64url");
  if (payload.length <= IV_LENGTH + TAG_LENGTH) {
    return null;
  }

  const iv = payload.subarray(0, IV_LENGTH);
  const tag = payload.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const data = payload.subarray(IV_LENGTH + TAG_LENGTH);
  try {
    const decipher = createDecipheriv(ALGORITHM, deriveKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Full account number for a payment file. Throws when ciphertext cannot be
 * opened, so a file is never built from the raw ciphertext or a guessed number.
 */
export function requireDecryptedAccountNumber(
  stored: string | null | undefined,
): string {
  const plain = decryptAccountNumber(stored);
  if (!plain || isEncryptedAccountNumber(plain) || isMaskedAccountDisplay(plain)) {
    throw new BankAccountDecryptError();
  }
  return plain;
}

/** UI value: plaintext when it can be opened, otherwise the stored last four. */
export function accountNumberForDisplay(
  stored: string | null | undefined,
  lastFour: string | null | undefined,
): string {
  const plain = decryptAccountNumber(stored);
  if (plain && !isEncryptedAccountNumber(plain) && !isMaskedAccountDisplay(plain)) {
    return plain;
  }
  const tail = (lastFour ?? "").replace(/\D/g, "").slice(-4);
  return tail ? `••••${tail}` : "";
}

/** Safe for logs / audit — never returns plaintext digits beyond last four. */
export function maskAccountNumberForLog(value: string | null | undefined): string {
  const plaintext = (() => {
    try {
      return decryptAccountNumber(value);
    } catch {
      return null;
    }
  })();
  if (!plaintext) {
    return "••••";
  }
  const digits = plaintext.replace(/\D/g, "");
  if (digits.length >= 4) {
    return `••••${digits.slice(-4)}`;
  }
  return "••••";
}
