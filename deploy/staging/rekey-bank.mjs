// Staging only: replace every stored bank account number with a fictional
// one, encrypted under the STAGING BANK_ACCOUNT_ENCRYPTION_KEY, so payments,
// ACH previews and exports work end to end without real account numbers.
// Runs inside the staging app container: `node /staging/rekey-bank.mjs`.
//
// NIS, BIR and ID numbers encrypted under the production key (`id1:`, key
// sha256("identity:" + bank key), src/modules/hr/lib/identity-crypto.ts)
// can't be opened on staging either: each is replaced with a fictional
// number encrypted under the staging key. Plain values are left as they are.
import crypto from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire("/app/package.json");
const pg = require("pg");

const url = process.env.DATABASE_URL ?? "";
const material = process.env.BANK_ACCOUNT_ENCRYPTION_KEY?.trim();
if (!/staging/.test(url)) throw new Error("Refusing: DATABASE_URL is not a staging database.");
if (!material || material.length < 16) throw new Error("BANK_ACCOUNT_ENCRYPTION_KEY not set.");

const key = crypto.createHash("sha256").update(material, "utf8").digest();
const encrypt = (plain) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url")}`;
};
// Deterministic fictional account number per source row (10 digits, starts 7).
const fake = (id) => "7" + String(parseInt(crypto.createHash("sha256").update(id).digest("hex").slice(0, 12), 16)).slice(-9).padStart(9, "0");

// --- Identity numbers -----------------------------------------------------
const idKey = crypto.createHash("sha256").update(`identity:${material}`, "utf8").digest();
const ID_KEYS = new Set(["nisNumber", "birNumber", "idNumber"]);
const opensWithStagingKey = (value) => {
  const p = Buffer.from(value.slice(4), "base64url");
  if (p.length <= 28) return false;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", idKey, p.subarray(0, 12));
    d.setAuthTag(p.subarray(12, 28));
    Buffer.concat([d.update(p.subarray(28)), d.final()]);
    return true;
  } catch {
    return false;
  }
};
const sealIdentity = (plain) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", idKey, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `id1:${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url")}`;
};
// Deterministic fictional number per person (seed) and field, in the field's usual shape.
const digits = (seed, field, n) => String(BigInt("0x" + crypto.createHash("sha256").update(`${field}:${seed}`).digest("hex").slice(0, 15))).slice(-n).padStart(n, "0");
const fakeIdentity = (seed, field) =>
  field === "birNumber" ? `9${digits(seed, field, 6)}-${digits(seed, "check", 1)}` : field === "nisNumber" ? `9${digits(seed, field, 7)}` : `9${digits(seed, field, 10)}`;

async function replaceIdentityNumbers(client) {
  let replaced = 0;
  const swap = (value, seed, field) => {
    if (typeof value !== "string" || !value.startsWith("id1:") || opensWithStagingKey(value)) return value;
    replaced += 1;
    return sealIdentity(fakeIdentity(seed, field));
  };
  const walk = (node, seed, field = null) => {
    if (typeof node === "string") return field ? swap(node, seed, field) : node;
    if (Array.isArray(node)) return node.map((v) => walk(v, seed, field));
    if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v, seed, field ?? (ID_KEYS.has(k) ? k : null))]));
    return node;
  };
  const { rows: targets } = await client.query(`
    SELECT table_schema AS s, table_name AS t, column_name AS c, data_type IN ('json', 'jsonb') AS j,
           EXISTS (SELECT 1 FROM information_schema.columns e WHERE e.table_schema = c.table_schema
                     AND e.table_name = c.table_name AND e.column_name = 'employeeId') AS "hasEmployee"
      FROM information_schema.columns c
     WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
       AND ((column_name IN ('nisNumber', 'birNumber', 'idNumber') AND data_type IN ('text', 'character varying'))
            OR data_type IN ('json', 'jsonb'))`);
  for (const target of targets) {
    const rel = `"${target.s}"."${target.t}"`;
    const col = `"${target.c}"`;
    // The same person gets the same fictional number everywhere they appear.
    const seedCol = `${target.s}.${target.t}` === "hr.employees" ? "id" : target.hasEmployee ? `"employeeId"` : "ctid::text";
    const { rows } = await client.query(
      `SELECT ctid::text AS ref, ${seedCol === "id" ? "id" : seedCol} AS seed, ${col} AS v FROM ${rel} WHERE ${col}::text LIKE ${target.j ? `'%"id1:%'` : `'id1:%'`}`,
    );
    for (const row of rows) {
      const seed = row.seed ?? row.ref;
      const next = target.j ? walk(row.v, seed) : swap(row.v, seed, target.c);
      const same = target.j ? JSON.stringify(next) === JSON.stringify(row.v) : next === row.v;
      if (!same) await client.query(`UPDATE ${rel} SET ${col} = $1 WHERE ctid = $2::tid`, [target.j ? JSON.stringify(next) : next, row.ref]);
    }
  }
  return replaced;
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query("BEGIN");
  const accounts = await client.query(`SELECT id FROM payroll.employee_bank_accounts`);
  for (const { id } of accounts.rows) {
    const n = fake(id);
    await client.query(
      `UPDATE payroll.employee_bank_accounts SET "accountNumber" = $1, "accountNumberLastFour" = $2 WHERE id = $3`,
      [encrypt(n), n.slice(-4), id],
    );
  }
  const allocations = await client.query(`SELECT id, "employeeBankAccountId" AS acct FROM payroll.payroll_payment_allocations`);
  for (const { id, acct } of allocations.rows) {
    const n = fake(acct ?? id);
    await client.query(
      `UPDATE payroll.payroll_payment_allocations SET "accountNumberEncrypted" = $1, "accountNumberMasked" = $2 WHERE id = $3`,
      [encrypt(n), `******${n.slice(-4)}`, id],
    );
  }
  await client.query(`UPDATE payroll.ach_payment_batch_details d SET "accountNumberMasked" = a."accountNumberMasked"
                      FROM payroll.payroll_payment_allocations a WHERE a.id = d."payrollPaymentAllocationId"`);
  const identityReplaced = await replaceIdentityNumbers(client);
  await client.query("COMMIT");
  console.log(`rekeyed ${accounts.rowCount} bank accounts and ${allocations.rowCount} payment allocations; ${identityReplaced} identity numbers made fictional`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
