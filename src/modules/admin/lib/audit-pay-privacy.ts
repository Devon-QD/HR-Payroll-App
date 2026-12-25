import type { Prisma } from "@/generated/prisma/client";

/**
 * What an audit trail reader may see of pay. Rows always show who did what,
 * to which record and when; amounts and bank details need the same access as
 * the pages they come from.
 */
export type AuditPayAccess = {
  /** Payslips, pay runs and bank details. */
  payroll: boolean;
  /** Salary, allowances and gratuity on contracts. */
  remuneration: boolean;
};

export const HIDDEN_PAY_VALUE = "Hidden: pay";
export const HIDDEN_PAY_DESCRIPTION = "Payroll change. The details need payroll access.";

export function auditPayAccess(can: (code: string) => boolean): AuditPayAccess {
  const payroll = can("payroll.view") || can("payroll.manage");
  return { payroll, remuneration: payroll || can("contracts.remuneration.view") };
}

const PAY_KEY =
  /salary|allowance|gratuity|gross|netpay|netamount|paye(?!e)|deduction|bank|accountnumber|accountname|taxable|wage|earning|remuneration|bonus|commission|payrate|hourlyrate|dailyrate|compensation|pension|loan/i;
const MONEY = /\b\d{1,3}(?:,\d{3})*\.\d{2}\b|\b\d{4,}\.\d{2}\b/g;

function hidePayKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(hidePayKeys);
  if (value == null || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  // A change listed as { field: "baseSalary", from, to }.
  const named = [record.field, record.key, record.label].some((name) => typeof name === "string" && PAY_KEY.test(name));
  return Object.fromEntries(
    Object.entries(record).map(([key, entry]) => {
      if (entry == null) return [key, entry];
      if (PAY_KEY.test(key) || (named && !["field", "key", "label"].includes(key))) return [key, HIDDEN_PAY_VALUE];
      return [key, hidePayKeys(entry)];
    }),
  );
}

type AuditRow = { moduleKey: string; entityType: string; description: string | null; oldValues?: unknown; newValues?: unknown };

const isContractRow = (row: Pick<AuditRow, "entityType">) => /contract|gratuity|salary/i.test(row.entityType);

export function hidePayInAuditRow<T extends AuditRow>(row: T, access: AuditPayAccess): T {
  if (access.payroll) return row;
  if (row.moduleKey === "payroll") {
    return { ...row, description: HIDDEN_PAY_DESCRIPTION, ...("oldValues" in row ? { oldValues: null } : {}), ...("newValues" in row ? { newValues: null } : {}) };
  }
  if (access.remuneration) return row;
  return {
    ...row,
    description: row.description && isContractRow(row) ? row.description.replace(MONEY, "(amount hidden)") : row.description,
    ...("oldValues" in row ? { oldValues: hidePayKeys(row.oldValues) } : {}),
    ...("newValues" in row ? { newValues: hidePayKeys(row.newValues) } : {}),
  };
}

/**
 * Searching descriptions must not find what the reader can't see, or a guess
 * at an amount would confirm it.
 */
export function searchableDescriptionWhere(query: string, access: AuditPayAccess): Prisma.AuditEventWhereInput {
  const match: Prisma.AuditEventWhereInput = { description: { contains: query, mode: "insensitive" } };
  if (access.payroll) return match;
  const hidden: Prisma.AuditEventWhereInput[] = [{ moduleKey: "payroll" }];
  if (!access.remuneration) {
    for (const word of ["contract", "gratuity", "salary"]) hidden.push({ entityType: { contains: word, mode: "insensitive" } });
  }
  return { AND: [match, { NOT: { OR: hidden } }] };
}
