// Runs INSIDE a one-off container of the app image, after a restore, when the
// backup came from an install with different encryption keys. hr-restore.sh
// pipes it in on stdin with the keys prepended as a first line:
//   const KEYS = { old: {...}, new: {...} };
// (key material strings: bank, mfa, messages, smtp, share — already resolved
// with the app's own fallbacks). Only domains whose old and new material
// differ are touched. Everything is one transaction; prints counts only,
// never keys or values. Mirrors:
//   bank      src/modules/payroll/lib/bank-account-crypto.ts   v1: base64url, sha256(m)
//   identity  src/modules/hr/lib/identity-crypto.ts            id1: base64url, sha256("identity:"+bank m)
//             (NIS/BIR/ID numbers in any text column of that name and inside any JSON column)
//   mfa       src/modules/auth/lib/mfa-crypto.ts               mfa1: base64, sha256("enc:"+m)
//   messages  src/modules/communication/messages/lib/message-crypto.ts (adds a wrapped key per conversation)
//   smtp      src/modules/notifications/lib/smtp-secret-crypto.ts v1: base64url, sha256(m)
//   share     src/modules/admin/lib/backup-secret-crypto.ts    v1: base64url, sha256("backup-share:"+m)
/* global KEYS */
import crypto from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire("/app/package.json");
const pg = require("pg");

const IV = 12;
const TAG = 16;
const sha = (text) => crypto.createHash("sha256").update(text, "utf8").digest();

function openGcm(key, payload, aad) {
  if (payload.length <= IV + TAG) return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key, payload.subarray(0, IV));
    if (aad) d.setAAD(Buffer.from(aad, "utf8"));
    d.setAuthTag(payload.subarray(IV, IV + TAG));
    return Buffer.concat([d.update(payload.subarray(IV + TAG)), d.final()]);
  } catch {
    return null;
  }
}
function sealGcm(key, plain, aad) {
  const iv = crypto.randomBytes(IV);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  if (aad) c.setAAD(Buffer.from(aad, "utf8"));
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

/** A "v1:" base64url value re-encrypted from oldKey to newKey; null if oldKey can't open it. */
function rekeyV1(value, oldKey, newKey) {
  if (typeof value !== "string" || !value.startsWith("v1:")) return null;
  const plain = openGcm(oldKey, Buffer.from(value.slice(3), "base64url"));
  return plain ? `v1:${sealGcm(newKey, plain).toString("base64url")}` : null;
}

const changed = (name) => Boolean(KEYS.old[name]) && Boolean(KEYS.new[name]) && KEYS.old[name] !== KEYS.new[name];
const counts = {};
const bump = (name, ok) => {
  counts[name] ??= { converted: 0, unreadable: 0 };
  counts[name][ok ? "converted" : "unreadable"] += 1;
};

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("BEGIN");

  if (changed("bank")) {
    const oldKey = sha(KEYS.old.bank);
    const newKey = sha(KEYS.new.bank);
    for (const [table, column] of [
      ["payroll.employee_bank_accounts", "accountNumber"],
      ["payroll.payroll_payment_allocations", "accountNumberEncrypted"],
    ]) {
      const { rows } = await client.query(`SELECT id, "${column}" AS v FROM ${table} WHERE "${column}" LIKE 'v1:%'`);
      for (const row of rows) {
        const next = rekeyV1(row.v, oldKey, newKey);
        bump("bank", Boolean(next));
        if (next) await client.query(`UPDATE ${table} SET "${column}" = $1 WHERE id = $2`, [next, row.id]);
      }
    }
    // Bank change requests keep the new account number inside their JSON.
    const walk = (node) => {
      if (typeof node === "string") {
        const next = rekeyV1(node, oldKey, newKey);
        if (node.startsWith("v1:")) bump("bank", Boolean(next));
        return next ?? node;
      }
      if (Array.isArray(node)) return node.map(walk);
      if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
      return node;
    };
    const { rows } = await client.query(
      `SELECT id, changes, "previousValues" FROM hr.employee_change_requests WHERE changes::text LIKE '%"v1:%' OR "previousValues"::text LIKE '%"v1:%'`,
    );
    for (const row of rows) {
      await client.query(`UPDATE hr.employee_change_requests SET changes = $1, "previousValues" = $2 WHERE id = $3`, [
        JSON.stringify(walk(row.changes)),
        row.previousValues == null ? null : JSON.stringify(walk(row.previousValues)),
        row.id,
      ]);
    }
  }

  // NIS, BIR and ID numbers: key derived from the bank material, so they move
  // with it. Same places as scripts/identity-numbers.mjs: text columns named
  // nisNumber/birNumber/idNumber and every string beneath those keys in JSON.
  if (changed("bank")) {
    const idKey = (m) => sha(`identity:${m}`);
    const oldKey = idKey(KEYS.old.bank);
    const newKey = idKey(KEYS.new.bank);
    const ID_KEYS = new Set(["nisNumber", "birNumber", "idNumber"]);
    const rekeyId = (value) => {
      if (typeof value !== "string" || !value.startsWith("id1:")) return value;
      const plain = openGcm(oldKey, Buffer.from(value.slice(4), "base64url"));
      bump("identity", Boolean(plain));
      return plain ? `id1:${sealGcm(newKey, plain).toString("base64url")}` : value;
    };
    const walk = (node, under = false) => {
      if (typeof node === "string") return under ? rekeyId(node) : node;
      if (Array.isArray(node)) return node.map((v) => walk(v, under));
      if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v, under || ID_KEYS.has(k))]));
      return node;
    };
    const { rows: targets } = await client.query(`
      SELECT table_schema AS s, table_name AS t, column_name AS c, data_type IN ('json', 'jsonb') AS j
        FROM information_schema.columns
       WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
         AND ((column_name IN ('nisNumber', 'birNumber', 'idNumber') AND data_type IN ('text', 'character varying'))
              OR data_type IN ('json', 'jsonb'))`);
    for (const target of targets) {
      const rel = `"${target.s}"."${target.t}"`;
      const col = `"${target.c}"`;
      const { rows } = await client.query(
        target.j
          ? `SELECT ctid::text AS ref, ${col} AS v FROM ${rel} WHERE ${col}::text LIKE '%"id1:%'`
          : `SELECT ctid::text AS ref, ${col} AS v FROM ${rel} WHERE ${col} LIKE 'id1:%'`,
      );
      for (const row of rows) {
        const next = target.j ? walk(row.v) : rekeyId(row.v);
        const same = target.j ? JSON.stringify(next) === JSON.stringify(row.v) : next === row.v;
        if (!same) {
          await client.query(`UPDATE ${rel} SET ${col} = $1 WHERE ctid = $2::tid`, [target.j ? JSON.stringify(next) : next, row.ref]);
        }
      }
    }
  }

  if (changed("mfa")) {
    const oldKey = sha(`enc:${KEYS.old.mfa}`);
    const newKey = sha(`enc:${KEYS.new.mfa}`);
    const { rows } = await client.query(`SELECT id, "secretCiphertext" AS v FROM core.user_mfa_factors WHERE "secretCiphertext" LIKE 'mfa1:%'`);
    for (const row of rows) {
      const plain = openGcm(oldKey, Buffer.from(row.v.slice(5), "base64"));
      bump("mfa", Boolean(plain));
      if (plain) {
        await client.query(`UPDATE core.user_mfa_factors SET "secretCiphertext" = $1 WHERE id = $2`, [
          `mfa1:${sealGcm(newKey, plain).toString("base64")}`,
          row.id,
        ]);
      }
    }
    // Recovery codes are stored only as keyed digests, so they can't be
    // converted: count the people who will need new ones.
    const { rows: codes } = await client.query(`SELECT count(DISTINCT "userId")::int AS n FROM core.user_mfa_recovery_codes WHERE "usedAt" IS NULL`).catch(() => ({ rows: [{ n: 0 }] }));
    counts.recoveryCodeUsers = codes[0]?.n ?? 0;
  }

  if (changed("messages")) {
    const derive = (m) => ({
      id: crypto.createHash("sha256").update(`messages-kid:${m}`, "utf8").digest("hex").slice(0, 16),
      kek: crypto.createHash("sha256").update(`messages-kek:${m}`, "utf8").digest(),
    });
    const prev = derive(KEYS.old.messages);
    const cur = derive(KEYS.new.messages);
    const aad = (conversationId, version) => `messages-key:${conversationId}:v${version}`;
    const { rows } = await client.query(
      `SELECT k."conversationId", k."keyVersion", k."wrappedKey" FROM core.message_conversation_keys k
        WHERE k."masterKeyId" = $1 AND NOT EXISTS (SELECT 1 FROM core.message_conversation_keys n
          WHERE n."conversationId" = k."conversationId" AND n."keyVersion" = k."keyVersion" AND n."masterKeyId" = $2)`,
      [prev.id, cur.id],
    );
    for (const row of rows) {
      const dataKey = row.wrappedKey.startsWith("wk1:")
        ? openGcm(prev.kek, Buffer.from(row.wrappedKey.slice(4), "base64"), aad(row.conversationId, row.keyVersion))
        : null;
      bump("messages", Boolean(dataKey));
      if (!dataKey) continue;
      const wrapped = `wk1:${sealGcm(cur.kek, dataKey, aad(row.conversationId, row.keyVersion)).toString("base64")}`;
      dataKey.fill(0);
      await client.query(
        `INSERT INTO core.message_conversation_keys ("id", "conversationId", "keyVersion", "masterKeyId", "wrappedKey", "createdAt")
         VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP) ON CONFLICT ("conversationId", "keyVersion", "masterKeyId") DO NOTHING`,
        [crypto.randomUUID(), row.conversationId, row.keyVersion, cur.id, wrapped],
      );
    }
  }

  const rekeySetting = async (code, name, pathOf, keyOf) => {
    if (!changed(name)) return;
    const { rows } = await client.query(`SELECT id, value FROM core.domain_settings WHERE "settingCode" = $1`, [code]);
    for (const row of rows) {
      const value = row.value;
      const holder = pathOf(value);
      if (!holder || typeof holder.obj?.[holder.key] !== "string" || !holder.obj[holder.key].startsWith("v1:")) continue;
      const next = rekeyV1(holder.obj[holder.key], keyOf(KEYS.old[name]), keyOf(KEYS.new[name]));
      bump(name, Boolean(next));
      if (!next) continue;
      holder.obj[holder.key] = next;
      await client.query(`UPDATE core.domain_settings SET value = $1 WHERE id = $2`, [JSON.stringify(value), row.id]);
    }
  };
  await rekeySetting("notifications.smtp", "smtp", (v) => (v && typeof v === "object" ? { obj: v, key: "passwordEncrypted" } : null), (m) => sha(m));
  await rekeySetting("backup.offsite", "share", (v) => (v?.network && typeof v.network === "object" ? { obj: v.network, key: "passwordCipher" } : null), (m) => sha(`backup-share:${m}`));

  await client.query("COMMIT");
  console.log(JSON.stringify({ rekeyed: counts }));
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("rekey aborted, nothing changed:", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
} finally {
  await client.end();
}
