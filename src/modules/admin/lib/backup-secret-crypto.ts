/**
 * AES-256-GCM for the network-share password in Settings → Backups.
 * Stored as `v1:<base64url(iv|tag|ciphertext)>`. Key: sha256("backup-share:" +
 * BACKUP_ENCRYPTION_KEY or AUTH_SECRET). The server's backup script decrypts it
 * inside the app container (deploy/backup/decrypt-share-password.mjs mirrors
 * this exactly), so the password never sits in a file on the server.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const PREFIX = "v1:";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function key(): Buffer {
  const material = process.env.BACKUP_ENCRYPTION_KEY?.trim() || process.env.AUTH_SECRET?.trim() || "";
  if (material.length < 16) throw new Error("Backup password encryption needs BACKUP_ENCRYPTION_KEY or AUTH_SECRET (min 16 characters).");
  return createHash("sha256").update(`backup-share:${material}`, "utf8").digest();
}

export function encryptBackupSecret(plaintext: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

export function decryptBackupSecret(stored: string): string {
  if (!stored.startsWith(PREFIX)) throw new Error("Not an encrypted backup secret.");
  const payload = Buffer.from(stored.slice(PREFIX.length), "base64url");
  if (payload.length <= IV_LENGTH + TAG_LENGTH) throw new Error("Invalid encrypted backup secret.");
  const decipher = createDecipheriv("aes-256-gcm", key(), payload.subarray(0, IV_LENGTH));
  decipher.setAuthTag(payload.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
  return Buffer.concat([decipher.update(payload.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]).toString("utf8");
}
