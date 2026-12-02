#!/usr/bin/env node
/**
 * Master-key rotation for direct messages.
 *
 * Message bodies are encrypted with a per-conversation data key; only that
 * data key is wrapped by the master key (MESSAGES_ENCRYPTION_KEY). Rotating
 * the master key therefore never touches a message: for every conversation
 * this ADDS a row to core.message_conversation_keys holding the same data
 * key wrapped by the new master. Existing rows are never changed or deleted.
 *
 *   1. Generate a new key (openssl rand -base64 48).
 *   2. Set it as MESSAGES_ENCRYPTION_KEY and the old one as
 *      MESSAGES_ENCRYPTION_KEY_PREVIOUS; redeploy. (Reads keep working: the
 *      app tries the current key, then the previous one.)
 *   3. In the app container (plain Node + pg, no tsx needed):
 *        node rewrap-message-keys.mjs            # dry run: counts only
 *        node rewrap-message-keys.mjs --apply    # add the new wrapped keys
 *   4. Remove MESSAGES_ENCRYPTION_KEY_PREVIOUS and destroy the old key.
 *
 * Re-running is safe (conversations that already have a row for the current
 * key are skipped). One transaction; any data key the previous key cannot
 * open aborts the run without changes. Prints counts only — never keys or
 * message content (it never reads messages at all).
 */
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const MIN_LENGTH = 32;
const PREFIX = "wk1:";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/** Same derivation as src/modules/communication/messages/lib/message-crypto.ts. */
export function deriveMasterKey(material) {
  return {
    id: crypto.createHash("sha256").update(`messages-kid:${material}`, "utf8").digest("hex").slice(0, 16),
    kek: crypto.createHash("sha256").update(`messages-kek:${material}`, "utf8").digest(),
  };
}

const keyAad = (conversationId, keyVersion) => `messages-key:${conversationId}:v${keyVersion}`;

export function unwrap(wrappedKey, kek, conversationId, keyVersion) {
  if (!wrappedKey.startsWith(PREFIX)) throw new Error("Unrecognised wrapped key format.");
  const payload = Buffer.from(wrappedKey.slice(PREFIX.length), "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", kek, payload.subarray(0, IV_LENGTH));
  decipher.setAAD(Buffer.from(keyAad(conversationId, keyVersion), "utf8"));
  decipher.setAuthTag(payload.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
  return Buffer.concat([decipher.update(payload.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]);
}

export function wrap(dataKey, kek, conversationId, keyVersion) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", kek, iv);
  cipher.setAAD(Buffer.from(keyAad(conversationId, keyVersion), "utf8"));
  const encrypted = Buffer.concat([cipher.update(dataKey), cipher.final()]);
  return `${PREFIX}${Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64")}`;
}

function material(name) {
  const value = process.env[name]?.trim();
  if (!value || value.length < MIN_LENGTH) {
    console.error(`${name} must be set (min ${MIN_LENGTH} characters).`);
    process.exit(2);
  }
  return value;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const current = deriveMasterKey(material("MESSAGES_ENCRYPTION_KEY"));
  const previous = deriveMasterKey(material("MESSAGES_ENCRYPTION_KEY_PREVIOUS"));
  if (current.id === previous.id) {
    console.error("The current and previous keys are the same; nothing to rotate.");
    process.exit(2);
  }

  const require = createRequire(import.meta.url);
  const pg = require("pg");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT k."conversationId", k."keyVersion", k."wrappedKey"
         FROM "core"."message_conversation_keys" k
        WHERE k."masterKeyId" = $1
          AND NOT EXISTS (
            SELECT 1 FROM "core"."message_conversation_keys" n
             WHERE n."conversationId" = k."conversationId"
               AND n."keyVersion" = k."keyVersion"
               AND n."masterKeyId" = $2)`,
      [previous.id, current.id],
    );
    let added = 0;
    for (const row of rows) {
      const dataKey = unwrap(row.wrappedKey, previous.kek, row.conversationId, row.keyVersion);
      if (apply) {
        await client.query(
          `INSERT INTO "core"."message_conversation_keys" ("id", "conversationId", "keyVersion", "masterKeyId", "wrappedKey", "createdAt")
           VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
           ON CONFLICT ("conversationId", "keyVersion", "masterKeyId") DO NOTHING`,
          [crypto.randomUUID(), row.conversationId, row.keyVersion, current.id, wrap(dataKey, current.kek, row.conversationId, row.keyVersion)],
        );
      }
      dataKey.fill(0);
      added += 1;
    }
    const { rows: missing } = await client.query(
      `SELECT count(DISTINCT c."id")::int AS n FROM "core"."message_conversations" c
        WHERE NOT EXISTS (SELECT 1 FROM "core"."message_conversation_keys" k
                           WHERE k."conversationId" = c."id" AND k."masterKeyId" = ANY($1))`,
      [[current.id, previous.id]],
    );
    await client.query(apply ? "COMMIT" : "ROLLBACK");
    console.log(
      JSON.stringify({
        mode: apply ? "apply" : "dry-run",
        currentKeyId: current.id,
        previousKeyId: previous.id,
        dataKeysRewrapped: added,
        conversationsWithNeitherKey: missing[0]?.n ?? 0,
      }),
    );
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Rotation aborted, nothing changed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
