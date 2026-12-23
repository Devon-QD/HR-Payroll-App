/**
 * Encryption at rest for statutory identity numbers: NIS, BIR and national
 * ID (`nisNumber`, `birNumber`, `idNumber`).
 *
 * Stored form: `id1:<base64url(iv|tag|ciphertext)>`, AES-256-GCM with a fresh
 * 96-bit IV. Its own prefix, so it is never mistaken for a bank `v1:` value.
 *
 * Key: sha256("identity:" + BANK_ACCOUNT_ENCRYPTION_KEY material). No new
 * environment variable, so existing installs keep starting after an update;
 * the "identity:" context keeps it a different key from the bank key.
 * Changing the bank key therefore re-keys identity numbers too
 * (scripts/rotate-bank-account-key.mjs and deploy/backup/rekey-restored.mjs
 * handle both).
 *
 * The whole app reads and writes through lib/prisma.ts, whose client
 * extension calls encryptIdentityKeysDeep on every write and
 * decryptIdentityKeysDeep on every result, so pages, payslips, TD4, the NIS
 * return and exports keep seeing plain numbers. That covers the Employee and
 * Payslip columns and every JSON copy (payslip snapshots, change requests,
 * audit values) whose key is one of the three names.
 *
 * Legacy plain text reads as-is, so old and encrypted rows work side by side
 * until scripts/identity-numbers.mjs encrypts the existing rows. A value
 * this key can't open is returned exactly as stored (never null): a form
 * that re-saves it writes the same ciphertext back instead of blanking a
 * number.
 *
 * Nothing here logs values.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { resolveEncryptionKeyMaterial } from "@/src/modules/payroll/lib/bank-account-crypto";

export const IDENTITY_CIPHER_PREFIX = "id1:";

/** Field / JSON key names that hold identity numbers anywhere in the data. */
export const IDENTITY_NUMBER_KEYS: ReadonlySet<string> = new Set(["nisNumber", "birNumber", "idNumber"]);

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

let cachedKey: { material: string; key: Buffer } | null = null;

function identityKey(): Buffer {
  const material = resolveEncryptionKeyMaterial();
  if (cachedKey?.material !== material) {
    cachedKey = { material, key: createHash("sha256").update(`identity:${material}`, "utf8").digest() };
  }
  return cachedKey.key;
}

export function isEncryptedIdentity(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(IDENTITY_CIPHER_PREFIX);
}

/** Masked display / audit forms ("••••1234") are never real numbers. */
function isMasked(value: string): boolean {
  return value.startsWith("•");
}

/**
 * Encrypt one identity number. Blank and null stay as they are; already
 * encrypted and masked values are returned unchanged.
 */
export function encryptIdentity<T extends string | null | undefined>(value: T): T {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed || isEncryptedIdentity(trimmed) || isMasked(trimmed)) return value;
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, identityKey(), iv);
  const body = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  return `${IDENTITY_CIPHER_PREFIX}${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url")}` as T;
}

/** The plain number, or null when this key can't open the value. */
export function tryDecryptIdentity(value: string): string | null {
  const payload = Buffer.from(value.slice(IDENTITY_CIPHER_PREFIX.length), "base64url");
  if (payload.length <= IV_LENGTH + TAG_LENGTH) return null;
  try {
    const decipher = createDecipheriv(ALGORITHM, identityKey(), payload.subarray(0, IV_LENGTH));
    decipher.setAuthTag(payload.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
    return Buffer.concat([decipher.update(payload.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Decrypt one stored value. Plain text passes through; a value this key
 * can't open is returned as stored.
 */
export function decryptIdentity<T extends string | null | undefined>(value: T): T {
  if (!isEncryptedIdentity(value)) return value;
  return (tryDecryptIdentity(value) ?? value) as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Walk a value and apply `transform` to every string held under an identity
 * key: the value itself, or every string beneath it, which covers Prisma's
 * `{ set: "…" }` update form and change requests' `{ from, to }`. Only plain
 * objects and arrays are entered (Decimal, Date, Buffer and Prisma's null
 * sentinels are left alone). Copy-on-write: the input is never mutated, and
 * an unchanged branch is returned as the same object.
 */
function mapIdentityKeys(
  node: unknown,
  transform: (value: string) => string,
  underIdentityKey = false,
): unknown {
  if (typeof node === "string") return underIdentityKey ? transform(node) : node;
  if (Array.isArray(node)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < node.length; i++) {
      const next = mapIdentityKeys(node[i], transform, underIdentityKey);
      if (next !== node[i]) {
        out ??= node.slice();
        out[i] = next;
      }
    }
    return out ?? node;
  }
  if (!isPlainObject(node)) return node;
  let out: Record<string, unknown> | null = null;
  for (const key of Object.keys(node)) {
    const value = node[key];
    const next = mapIdentityKeys(value, transform, underIdentityKey || IDENTITY_NUMBER_KEYS.has(key));
    if (next !== value) {
      out ??= { ...node };
      out[key] = next;
    }
  }
  return out ?? node;
}

/** Encrypt every identity number inside write data (columns and JSON alike). */
export function encryptIdentityKeysDeep<T>(data: T): T {
  return mapIdentityKeys(data, (value) => encryptIdentity(value)) as T;
}

/** Decrypt every identity number inside a query result or stored JSON. */
export function decryptIdentityKeysDeep<T>(data: T): T {
  return mapIdentityKeys(data, (value) => decryptIdentity(value)) as T;
}
