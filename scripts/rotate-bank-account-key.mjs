#!/usr/bin/env node
/**
 * Re-encrypt stored bank account numbers from an old key to the current
 * BANK_ACCOUNT_ENCRYPTION_KEY.
 *
 * Use when data was encrypted under a different key (e.g. a dev fallback
 * secret on the machine the data was migrated from). Plain Node + pg so it
 * runs inside the production container without tsx.
 *
 *   OLD_BANK_ACCOUNT_ENCRYPTION_KEY='…' node scripts/rotate-bank-account-key.mjs          # dry run
 *   OLD_BANK_ACCOUNT_ENCRYPTION_KEY='…' node scripts/rotate-bank-account-key.mjs --apply  # write
 *
 * NIS, BIR and ID numbers are encrypted under a key derived from the bank key
 * (src/modules/hr/lib/identity-crypto.ts), so they are re-encrypted in the
 * same transaction by ./identity-numbers.mjs. Copy both files.
 *
 * Rows already readable with the current key are left alone, so re-running is
 * safe. Everything is written in one transaction; any row that neither key can
 * read aborts the run without changes. Prints counts only — never values.
 */
import crypto from "node:crypto";
import { createRequire } from "node:module";

import { identityKeyFrom, processIdentityNumbers } from "./identity-numbers.mjs";

const require = createRequire(import.meta.url);
const pg = require("pg");

const PREFIX = "v1:";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

const TARGETS = [
  { table: "payroll.employee_bank_accounts", column: "accountNumber" },
  { table: "payroll.payroll_payment_allocations", column: "accountNumberEncrypted" },
];

function keyFrom(material) {
  return crypto.createHash("sha256").update(material, "utf8").digest();
}

export function decryptWith(stored, key) {
  const payload = Buffer.from(stored.slice(PREFIX.length), "base64url");
  if (payload.length <= IV_LENGTH + TAG_LENGTH) return null;
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    payload.subarray(0, IV_LENGTH),
  );
  decipher.setAuthTag(payload.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
  try {
    return Buffer.concat([
      decipher.update(payload.subarray(IV_LENGTH + TAG_LENGTH)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

export function encryptWith(plaintext, key) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `${PREFIX}${Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url")}`;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const oldMaterial = process.env.OLD_BANK_ACCOUNT_ENCRYPTION_KEY?.trim();
  const newMaterial = process.env.BANK_ACCOUNT_ENCRYPTION_KEY?.trim();

  if (!oldMaterial || oldMaterial.length < 16) {
    throw new Error("Set OLD_BANK_ACCOUNT_ENCRYPTION_KEY (min 16 characters).");
  }
  if (!newMaterial || newMaterial.length < 16) {
    throw new Error("BANK_ACCOUNT_ENCRYPTION_KEY (the new key) is not set.");
  }
  if (oldMaterial === newMaterial) {
    throw new Error("Old and new keys are identical — nothing to rotate.");
  }

  const oldKey = keyFrom(oldMaterial);
  const newKey = keyFrom(newMaterial);
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  const summary = [];
  try {
    await client.query("BEGIN");
    for (const { table, column } of TARGETS) {
      const { rows } = await client.query(
        `SELECT id, "${column}" AS v FROM ${table} WHERE "${column}" LIKE 'v1:%' FOR UPDATE`,
      );
      let alreadyCurrent = 0;
      let rotated = 0;
      let unreadable = 0;
      for (const row of rows) {
        if (decryptWith(row.v, newKey) !== null) {
          alreadyCurrent += 1;
          continue;
        }
        const plaintext = decryptWith(row.v, oldKey);
        if (plaintext === null) {
          unreadable += 1;
          continue;
        }
        rotated += 1;
        if (apply) {
          await client.query(`UPDATE ${table} SET "${column}" = $1 WHERE id = $2`, [
            encryptWith(plaintext, newKey),
            row.id,
          ]);
        }
      }
      summary.push({ table, total: rows.length, alreadyCurrent, rotated, unreadable });
    }

    let identitySummary;
    try {
      identitySummary = await processIdentityNumbers(client, {
        mode: "rotate",
        key: identityKeyFrom(newMaterial),
        oldKey: identityKeyFrom(oldMaterial),
        write: apply,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.table(summary);
      if (error?.summary) console.table(error.summary);
      throw new Error(`Identity numbers: ${error instanceof Error ? error.message : error}`);
    }

    const unreadableTotal = summary.reduce((sum, s) => sum + s.unreadable, 0);
    if (unreadableTotal > 0) {
      await client.query("ROLLBACK");
      console.table(summary);
      throw new Error(
        `${unreadableTotal} value(s) can't be read with either key — nothing was changed.`,
      );
    }

    await client.query(apply ? "COMMIT" : "ROLLBACK");
    console.table(summary);
    console.table(identitySummary);
    console.log(
      apply
        ? "Applied: values re-encrypted with the current BANK_ACCOUNT_ENCRYPTION_KEY."
        : "Dry run only — re-run with --apply to write.",
    );
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
