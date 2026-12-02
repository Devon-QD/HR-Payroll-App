/**
 * Encryption at rest for direct messages (envelope encryption).
 *
 *   master key  MESSAGES_ENCRYPTION_KEY (env, min 32 characters)
 *     └─ wraps  one random 256-bit data key per conversation
 *                (core.message_conversation_keys.wrappedKey, "wk1:…")
 *          └─ encrypts every message body and the group name
 *                (core.direct_messages.bodyCiphertext, "dm1:<v>:…")
 *
 * All AES-256-GCM with a fresh 96-bit IV. The additional authenticated data
 * binds each ciphertext to its place (conversation, key version, message
 * id), so a row copied into another conversation or message fails to
 * decrypt instead of showing someone else's text.
 *
 * Rotation: set the new key as MESSAGES_ENCRYPTION_KEY and the old one as
 * MESSAGES_ENCRYPTION_KEY_PREVIOUS, run scripts/messages/rewrap-message-keys.ts
 * (adds a wrapped-key row per conversation for the new master; message rows
 * are untouched), then remove the previous key.
 *
 * Fails closed in production when the key is missing or short — there is
 * deliberately no fallback to AUTH_SECRET there. Outside production a
 * development key derived from AUTH_SECRET is used so local setups and tests
 * work without extra configuration.
 *
 * Nothing here logs: callers must never log plaintext or keys.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

export const MESSAGES_ENCRYPTION_KEY_MIN_LENGTH = 32;
export const BODY_CIPHER_PREFIX = "dm1:";
export const WRAPPED_KEY_PREFIX = "wk1:";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const DATA_KEY_LENGTH = 32;

export class MessagesKeyMissingError extends Error {
  constructor() {
    super(
      `MESSAGES_ENCRYPTION_KEY is required in production (min ${MESSAGES_ENCRYPTION_KEY_MIN_LENGTH} characters). Messages are unavailable until it is set.`,
    );
    this.name = "MessagesKeyMissingError";
  }
}

export type MasterKey = {
  /** Short public fingerprint stored beside each wrapped key. */
  id: string;
  /** Key-encryption key (never stored). */
  kek: Buffer;
};

function deriveMasterKey(material: string): MasterKey {
  return {
    id: createHash("sha256").update(`messages-kid:${material}`, "utf8").digest("hex").slice(0, 16),
    kek: createHash("sha256").update(`messages-kek:${material}`, "utf8").digest(),
  };
}

function dedicatedKey(name: string): string | null {
  const value = process.env[name]?.trim();
  return value && value.length >= MESSAGES_ENCRYPTION_KEY_MIN_LENGTH ? value : null;
}

function resolveCurrentMaterial(): string {
  const dedicated = dedicatedKey("MESSAGES_ENCRYPTION_KEY");
  if (dedicated) return dedicated;

  if (process.env.NODE_ENV === "production") {
    throw new MessagesKeyMissingError();
  }

  const authSecret = process.env.AUTH_SECRET?.trim();
  if (authSecret && authSecret.length >= 16) {
    // Domain-separated so the dev key never equals the session HMAC key.
    return `messages-dev-only:${authSecret}`;
  }

  throw new MessagesKeyMissingError();
}

/** The master key that wraps new data keys. Throws when not configured. */
export function currentMasterKey(): MasterKey {
  return deriveMasterKey(resolveCurrentMaterial());
}

/** Current first, then MESSAGES_ENCRYPTION_KEY_PREVIOUS during a rotation. */
export function availableMasterKeys(): MasterKey[] {
  const keys = [currentMasterKey()];
  const previous = dedicatedKey("MESSAGES_ENCRYPTION_KEY_PREVIOUS");
  if (previous) {
    const prev = deriveMasterKey(previous);
    if (prev.id !== keys[0]!.id) keys.push(prev);
  }
  return keys;
}

/** True when messages can be encrypted (key configured, or non-production). */
export function isMessagesKeyConfigured(): boolean {
  try {
    resolveCurrentMaterial();
    return true;
  } catch {
    return false;
  }
}

function seal(key: Buffer, plaintext: Buffer, aad: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

function open(key: Buffer, payloadBase64: string, aad: string): Buffer {
  const payload = Buffer.from(payloadBase64, "base64");
  if (payload.length < IV_LENGTH + TAG_LENGTH) {
    throw new Error("Message ciphertext is truncated.");
  }
  const decipher = createDecipheriv(ALGORITHM, key, payload.subarray(0, IV_LENGTH));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(payload.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
  return Buffer.concat([decipher.update(payload.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]);
}

const keyAad = (conversationId: string, keyVersion: number) => `messages-key:${conversationId}:v${keyVersion}`;

export function generateDataKey(): Buffer {
  return randomBytes(DATA_KEY_LENGTH);
}

export function wrapDataKey(
  dataKey: Buffer,
  context: { conversationId: string; keyVersion: number },
  master: MasterKey = currentMasterKey(),
): { masterKeyId: string; wrappedKey: string } {
  if (dataKey.length !== DATA_KEY_LENGTH) throw new Error("Invalid data key length.");
  return {
    masterKeyId: master.id,
    wrappedKey: `${WRAPPED_KEY_PREFIX}${seal(master.kek, dataKey, keyAad(context.conversationId, context.keyVersion))}`,
  };
}

/**
 * Unwraps the data key from whichever stored row a configured master key can
 * open (current first, then the previous key during a rotation).
 */
export function unwrapDataKey(
  rows: ReadonlyArray<{ masterKeyId: string; wrappedKey: string; keyVersion: number }>,
  conversationId: string,
  keyVersion: number,
  masters: MasterKey[] = availableMasterKeys(),
): Buffer {
  for (const master of masters) {
    const row = rows.find((r) => r.keyVersion === keyVersion && r.masterKeyId === master.id);
    if (!row) continue;
    if (!row.wrappedKey.startsWith(WRAPPED_KEY_PREFIX)) throw new Error("Unrecognised wrapped key format.");
    return open(master.kek, row.wrappedKey.slice(WRAPPED_KEY_PREFIX.length), keyAad(conversationId, keyVersion));
  }
  throw new Error("No configured master key can open this conversation's data key.");
}

export type CipherContext =
  | { kind: "message"; conversationId: string; messageId: string }
  | { kind: "title"; conversationId: string };

const bodyAad = (c: CipherContext, keyVersion: number) =>
  c.kind === "message"
    ? `messages-body:${c.conversationId}:${c.messageId}:v${keyVersion}`
    : `messages-title:${c.conversationId}:v${keyVersion}`;

export function encryptWithDataKey(
  plaintext: string,
  dataKey: Buffer,
  keyVersion: number,
  context: CipherContext,
): string {
  return `${BODY_CIPHER_PREFIX}${keyVersion}:${seal(dataKey, Buffer.from(plaintext, "utf8"), bodyAad(context, keyVersion))}`;
}

/** Key version a stored ciphertext was written with. */
export function ciphertextKeyVersion(ciphertext: string): number {
  const match = /^dm1:(\d+):/.exec(ciphertext);
  if (!match) throw new Error("Unrecognised message ciphertext format.");
  return Number(match[1]);
}

export function decryptWithDataKey(ciphertext: string, dataKey: Buffer, context: CipherContext): string {
  const keyVersion = ciphertextKeyVersion(ciphertext);
  const payload = ciphertext.slice(`${BODY_CIPHER_PREFIX}${keyVersion}:`.length);
  return open(dataKey, payload, bodyAad(context, keyVersion)).toString("utf8");
}
