#!/usr/bin/env node
/**
 * Encrypt (or decrypt back) the NIS, BIR and ID numbers already stored in the
 * database. New writes are encrypted by the app itself (lib/prisma.ts); this
 * moves the rows written before that.
 *
 * Plain Node + pg, so it runs inside the app container without tsx. The
 * container has no scripts/ folder: pipe the file in.
 *
 *   docker exec -i <app> node --input-type=module - < scripts/identity-numbers.mjs                # dry run: counts only
 *   docker exec -i <app> node --input-type=module - --apply < scripts/identity-numbers.mjs        # encrypt
 *   docker exec -i <app> node --input-type=module - --decrypt < scripts/identity-numbers.mjs      # undo: back to plain text
 *   OLD_BANK_ACCOUNT_ENCRYPTION_KEY=… … --rotate --apply                                          # old key → current key
 *
 * scripts/rotate-bank-account-key.mjs imports this file and rotates identity
 * numbers in the same transaction as bank numbers (the identity key is
 * derived from the bank key), so copy both files when rotating.
 *
 * Where it looks: every text column named nisNumber, birNumber or idNumber
 * (hr.employees, payroll.payslips) and every JSON column, in any schema,
 * whose text mentions one of those keys (payslip snapshots, change requests,
 * audit values, …). Inside JSON every string beneath one of those keys is
 * changed, the same rule as src/modules/hr/lib/identity-crypto.ts. Masked
 * values ("••••1234") are left alone.
 *
 * Safety: one transaction. Before committing, every changed row is read back
 * and every value decrypted and compared with the original; any difference,
 * or any stored value the current key can't open, rolls everything back.
 * Re-running changes nothing. Prints counts only, never values or keys.
 *
 * Format and key must match src/modules/hr/lib/identity-crypto.ts:
 *   id1:<base64url(iv|tag|ciphertext)>, AES-256-GCM,
 *   key = sha256("identity:" + BANK_ACCOUNT_ENCRYPTION_KEY)
 */
import crypto from "node:crypto";
import { createRequire } from "node:module";

export const PREFIX = "id1:";
export const IDENTITY_KEYS = new Set(["nisNumber", "birNumber", "idNumber"]);
const IV = 12;
const TAG = 16;

export function identityKeyFrom(material) {
  return crypto.createHash("sha256").update(`identity:${material}`, "utf8").digest();
}

export function encryptWith(plain, key) {
  const iv = crypto.randomBytes(IV);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `${PREFIX}${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url")}`;
}

export function decryptWith(stored, key) {
  const payload = Buffer.from(stored.slice(PREFIX.length), "base64url");
  if (payload.length <= IV + TAG) return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key, payload.subarray(0, IV));
    d.setAuthTag(payload.subarray(IV, IV + TAG));
    return Buffer.concat([d.update(payload.subarray(IV + TAG)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Apply fn to every string beneath an identity key; returns a new value. */
export function walkIdentity(node, fn, under = false) {
  if (typeof node === "string") return under ? fn(node) : node;
  if (Array.isArray(node)) return node.map((v) => walkIdentity(v, fn, under));
  if (node && typeof node === "object") {
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walkIdentity(v, fn, under || IDENTITY_KEYS.has(k))]));
  }
  return node;
}

/** Every place identity numbers can live: text columns and JSON columns. */
export async function findIdentityTargets(client) {
  const { rows } = await client.query(`
    SELECT table_schema AS schema, table_name AS "table", column_name AS "column",
           CASE WHEN data_type IN ('json', 'jsonb') THEN 'json' ELSE 'text' END AS kind
      FROM information_schema.columns
     WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
       AND ((column_name IN ('nisNumber', 'birNumber', 'idNumber') AND data_type IN ('text', 'character varying'))
            OR data_type IN ('json', 'jsonb'))
     ORDER BY 1, 2, 3`);
  return rows;
}

const q = (name) => `"${name.replace(/"/g, '""')}"`;
const JSON_HINT = `(%s::text LIKE '%%"nisNumber"%%' OR %s::text LIKE '%%"birNumber"%%' OR %s::text LIKE '%%"idNumber"%%')`;

/**
 * Run one pass over every target inside the caller's transaction.
 * mode: "encrypt" | "decrypt" | "rotate" (old key → key).
 * Returns per-target counts; throws (caller rolls back) on anything unreadable
 * or any read-back mismatch.
 */
export async function processIdentityNumbers(client, { mode, key, oldKey = null, write = true }) {
  const masked = (s) => s.trim() === "" || s.startsWith("•");
  const summary = [];
  let unreadable = 0;
  const transform = (s, counts) => {
    if (masked(s)) return s;
    const encrypted = s.startsWith(PREFIX);
    if (mode === "encrypt") {
      if (encrypted) {
        if (decryptWith(s, key) === null) { counts.unreadable++; unreadable++; } else counts.alreadyDone++;
        return s;
      }
      counts.changed++;
      return encryptWith(s.trim(), key);
    }
    if (!encrypted) { counts.alreadyDone++; return s; }
    const plain = decryptWith(s, key);
    if (mode === "decrypt") {
      if (plain === null) { counts.unreadable++; unreadable++; return s; }
      counts.changed++;
      return plain;
    }
    // rotate
    if (plain !== null) { counts.alreadyDone++; return s; }
    const old = oldKey ? decryptWith(s, oldKey) : null;
    if (old === null) { counts.unreadable++; unreadable++; return s; }
    counts.changed++;
    return encryptWith(old, key);
  };
  // What a stored value means, for the read-back check.
  const meaning = (s) => {
    if (!s.startsWith(PREFIX)) return s.trim();
    return decryptWith(s, key) ?? (oldKey ? decryptWith(s, oldKey) : null);
  };

  for (const t of await findIdentityTargets(client)) {
    const rel = `${q(t.schema)}.${q(t.table)}`;
    const col = q(t.column);
    const counts = { target: `${t.schema}.${t.table}.${t.column}`, rows: 0, changed: 0, alreadyDone: 0, unreadable: 0 };
    const where = t.kind === "json" ? JSON_HINT.replaceAll("%s", col) : `${col} IS NOT NULL AND ${col} <> ''`;
    const { rows } = await client.query(`SELECT ctid::text AS ref, ${col} AS v FROM ${rel} WHERE ${where} FOR UPDATE`);
    for (const row of rows) {
      const before = row.v;
      const after = t.kind === "json" ? walkIdentity(before, (s) => transform(s, counts)) : transform(before, counts);
      const same = t.kind === "json" ? JSON.stringify(after) === JSON.stringify(before) : after === before;
      if (same) continue;
      counts.rows++;
      if (!write) continue;
      const { rows: updated } = await client.query(
        `UPDATE ${rel} SET ${col} = $1 WHERE ctid = $2::tid RETURNING ${col} AS v`,
        [t.kind === "json" ? JSON.stringify(after) : after, row.ref],
      );
      // Read-back: the stored value must mean exactly what it meant before.
      const stored = updated[0]?.v;
      const ok =
        t.kind === "json"
          ? JSON.stringify(walkIdentity(stored, meaning)) === JSON.stringify(walkIdentity(before, meaning))
          : meaning(stored) === meaning(before);
      if (!ok) throw new Error(`read-back mismatch in ${counts.target}: nothing was changed.`);
    }
    if (counts.rows || counts.alreadyDone || counts.unreadable) summary.push(counts);
  }
  if (unreadable > 0) {
    const error = new Error(`${unreadable} stored value(s) can't be read with the key: nothing was changed.`);
    error.summary = summary;
    throw error;
  }
  return summary;
}

function keyMaterial(name) {
  const value = process.env[name]?.trim();
  if (value && value.length >= 16) return value;
  if (name === "BANK_ACCOUNT_ENCRYPTION_KEY" && process.env.NODE_ENV !== "production") {
    const auth = process.env.AUTH_SECRET?.trim();
    if (auth && auth.length >= 16) return auth;
  }
  throw new Error(`Set ${name} (min 16 characters).`);
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes("--decrypt") ? "decrypt" : args.includes("--rotate") ? "rotate" : "encrypt";
  const write = args.includes("--apply") || args.includes("--decrypt");
  const key = identityKeyFrom(keyMaterial("BANK_ACCOUNT_ENCRYPTION_KEY"));
  const oldKey = mode === "rotate" ? identityKeyFrom(keyMaterial("OLD_BANK_ACCOUNT_ENCRYPTION_KEY")) : null;

  const require = createRequire(process.cwd() === "/app" ? "/app/package.json" : import.meta.url);
  const pg = require("pg");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    const summary = await processIdentityNumbers(client, { mode, key, oldKey, write });
    await client.query(write ? "COMMIT" : "ROLLBACK");
    console.table(summary);
    console.log(
      !write
        ? "Dry run only, nothing changed. Re-run with --apply to encrypt (or --decrypt to undo)."
        : mode === "decrypt"
          ? "Applied: identity numbers are back to plain text."
          : mode === "rotate"
            ? "Applied: identity numbers re-encrypted with the current key and checked."
            : "Applied: identity numbers encrypted and checked.",
    );
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error?.summary) console.table(error.summary);
    throw error;
  } finally {
    await client.end();
  }
}

const invokedDirectly = process.argv[1] === undefined || process.argv[1] === "-" || import.meta.url === `file://${process.argv[1]}`;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
