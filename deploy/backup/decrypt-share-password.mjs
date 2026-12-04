// Runs INSIDE the app container (piped in on stdin by hr-backup-lib.sh):
//   docker exec -i -e CIPHER="v1:…" turhc-connect-app node --input-type=module - < decrypt-share-password.mjs
// Prints the network-share password saved in Settings → Backups. Mirrors
// src/modules/admin/lib/backup-secret-crypto.ts exactly (AES-256-GCM, key =
// sha256("backup-share:" + BACKUP_ENCRYPTION_KEY or AUTH_SECRET)).
import { createDecipheriv, createHash } from "node:crypto";

const stored = process.env.CIPHER ?? "";
const material = process.env.BACKUP_ENCRYPTION_KEY?.trim() || process.env.AUTH_SECRET?.trim() || "";
if (!stored.startsWith("v1:") || material.length < 16) process.exit(2);
const payload = Buffer.from(stored.slice(3), "base64url");
const key = createHash("sha256").update(`backup-share:${material}`, "utf8").digest();
const decipher = createDecipheriv("aes-256-gcm", key, payload.subarray(0, 12));
decipher.setAuthTag(payload.subarray(12, 28));
process.stdout.write(Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString("utf8"));
