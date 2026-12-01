// Staging only: replace every stored bank account number with a fictional
// one, encrypted under the STAGING BANK_ACCOUNT_ENCRYPTION_KEY, so payments,
// ACH previews and exports work end to end without real account numbers.
// Runs inside the staging app container: `node /staging/rekey-bank.mjs`.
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
  await client.query("COMMIT");
  console.log(`rekeyed ${accounts.rowCount} bank accounts and ${allocations.rowCount} payment allocations`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
