/**
 * Days a year set by an employment profile (Leave Policy Studio, step 3).
 * Pure and client-safe. Every number comes from a version HR activated.
 */
import { serviceMonthsFor } from "@/src/modules/hr/lib/contract-leave-entitlement";
import { serviceStartOn, type ServiceFacts } from "@/src/modules/hr/lib/leave-service";
import { leaveTermsOn, type ProfileAssignmentInUse } from "@/src/modules/hr/lib/employment-profile";

export type ProfileAmount = {
  id: string;
  leaveTypeId: string;
  daysPerYear: number;
  minimumServiceMonths: number;
  maximumServiceMonths: number | null;
  /** A month's salary; both ends included. */
  minimumSalary: number | null;
  maximumSalary: number | null;
  jobClassificationId: string | null;
  prorateFirstYear: boolean;
  prorateFinalYear: boolean;
  /** The document the number comes from, and where in it. */
  sourceId?: string | null;
  sourceClause?: string | null;
};

export const PROFILE_AMOUNT_LIMITS = { days: 366, serviceMonths: 1200, salary: 999_999_999, rows: 200 } as const;

/** What an amount is chosen by. Null: not known, or it doesn't apply (a daily rate has no month's salary). */
export type AmountFacts = { serviceMonths: number | null; salary: number | null; jobClassificationId: string | null };

/**
 * The amount that fits a person, or null. A limit on something not known
 * never fits. One for the person's own job class wins over any class.
 */
export function matchProfileAmount(amounts: readonly ProfileAmount[], leaveTypeId: string, facts: AmountFacts): ProfileAmount | null {
  const fits = amounts.filter((row) => {
    if (row.leaveTypeId !== leaveTypeId) return false;
    if (row.jobClassificationId && row.jobClassificationId !== facts.jobClassificationId) return false;
    if (row.minimumServiceMonths > 0 || row.maximumServiceMonths != null) {
      if (facts.serviceMonths == null || facts.serviceMonths < row.minimumServiceMonths) return false;
      if (row.maximumServiceMonths != null && facts.serviceMonths > row.maximumServiceMonths) return false;
    }
    if (row.minimumSalary != null || row.maximumSalary != null) {
      if (facts.salary == null) return false;
      if (row.minimumSalary != null && facts.salary < row.minimumSalary) return false;
      if (row.maximumSalary != null && facts.salary > row.maximumSalary) return false;
    }
    return true;
  });
  return fits.find((row) => row.jobClassificationId) ?? fits[0] ?? null;
}

type Named = { id: string; name: string };

function overlap(a: { from: number; to: number | null }, b: { from: number; to: number | null }): boolean {
  return a.from <= (b.to ?? Infinity) && b.from <= (a.to ?? Infinity);
}

/** Problems that stop a draft being activated. Empty: ready. */
export function checkProfileAmounts(amounts: readonly ProfileAmount[], leaveTypes: readonly (Named & { requiresBalance: boolean })[], jobClasses: readonly Named[]): string[] {
  const problems: string[] = [];
  const types = new Map(leaveTypes.map((type) => [type.id, type]));
  const classes = new Set(jobClasses.map((row) => row.id));
  amounts.forEach((row, index) => {
    const type = types.get(row.leaveTypeId);
    if (!type) return problems.push("One of the leave types no longer exists. Refresh the page.");
    const say = (message: string) => problems.push(`${type.name}: ${message}`);
    if (!type.requiresBalance) say("it has no balance, so it can't have days a year.");
    if (!(row.daysPerYear >= 0 && row.daysPerYear <= PROFILE_AMOUNT_LIMITS.days)) say(`enter 0 to ${PROFILE_AMOUNT_LIMITS.days} days a year.`);
    if (!Number.isInteger(row.minimumServiceMonths) || row.minimumServiceMonths < 0 || row.minimumServiceMonths > PROFILE_AMOUNT_LIMITS.serviceMonths) say("enter the months of service as a whole number.");
    if (row.maximumServiceMonths != null && (!Number.isInteger(row.maximumServiceMonths) || row.maximumServiceMonths < row.minimumServiceMonths)) say("the last month of service can't be before the first.");
    if ((row.minimumSalary ?? 0) < 0 || (row.maximumSalary != null && row.maximumSalary < (row.minimumSalary ?? 0))) say("the highest salary can't be below the lowest.");
    if (row.jobClassificationId && !classes.has(row.jobClassificationId)) say("the job class no longer exists. Choose another.");
    const clash = amounts.slice(0, index).some(
      (other) =>
        other.leaveTypeId === row.leaveTypeId &&
        other.jobClassificationId === row.jobClassificationId &&
        overlap({ from: other.minimumServiceMonths, to: other.maximumServiceMonths }, { from: row.minimumServiceMonths, to: row.maximumServiceMonths }) &&
        overlap({ from: other.minimumSalary ?? 0, to: other.maximumSalary }, { from: row.minimumSalary ?? 0, to: row.maximumSalary }),
    );
    if (clash) say("two amounts fit the same person. Change the service, salary or job class so only one does.");
  });
  return [...new Set(problems)];
}

const plain = (value: number) => String(Number(value.toFixed(2)));
export const daysInWords = (value: number) => `${plain(value)} ${value === 1 ? "day" : "days"}`;
const money = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** One amount in words: "20 days a year, from 12 months of service, salary $5,000.01 or more". */
export function describeProfileAmount(row: ProfileAmount, jobClassName?: string | null): string {
  const parts = [`${daysInWords(row.daysPerYear)} a year`];
  if (row.maximumServiceMonths != null) parts.push(`${row.minimumServiceMonths} to ${row.maximumServiceMonths} months of service`);
  else if (row.minimumServiceMonths > 0) parts.push(`from ${row.minimumServiceMonths} months of service`);
  if (row.minimumSalary != null && row.maximumSalary != null) parts.push(`salary ${money(row.minimumSalary)} to ${money(row.maximumSalary)}`);
  else if (row.minimumSalary != null) parts.push(`salary ${money(row.minimumSalary)} or more`);
  else if (row.maximumSalary != null) parts.push(`salary up to ${money(row.maximumSalary)}`);
  if (row.jobClassificationId) parts.push(`${jobClassName ?? "one job class"} only`);
  return parts.join(", ");
}

/** What the contract form needs to say which days the person's profile gives. */
export type ContractProfileAmounts = {
  assignments: ProfileAssignmentInUse[];
  /** Leave type by kind shown on the form. */
  leaveTypeIds: { VAC: string | null; SICK: string | null; PERSONAL: string | null };
  /** What decides where service starts, without the contract being typed. */
  service: ServiceFacts;
  serviceMonths: "COMPLETED" | "STARTED";
  jobClassByPosition: Record<string, string>;
};

/** The profile amount for a contract as it is being typed, or null. */
export function profileAmountForContract(
  source: ContractProfileAmounts | null | undefined,
  kind: keyof ContractProfileAmounts["leaveTypeIds"],
  contract: { startDate: string; salary: string; salaried: boolean; positionId: string; changeType?: string },
): { profileName: string; amount: ProfileAmount } | null {
  const leaveTypeId = source?.leaveTypeIds[kind];
  if (!source || !leaveTypeId || !/^\d{4}-\d{2}-\d{2}$/.test(contract.startDate)) return null;
  const terms = leaveTermsOn(source.assignments, contract.startDate);
  if (!terms || !terms.offered.has(leaveTypeId)) return null;
  const salary = contract.salary.trim() === "" ? NaN : Number(contract.salary);
  const service = { ...source.service, periods: [...source.service.periods, { start: contract.startDate, end: null, changeType: contract.changeType }] };
  const from = serviceStartOn(service, contract.startDate);
  const amount = matchProfileAmount(terms.amounts, leaveTypeId, {
    serviceMonths: from ? serviceMonthsFor(new Date(`${from}T00:00:00.000Z`), new Date(`${contract.startDate}T00:00:00.000Z`), source.serviceMonths) : null,
    salary: contract.salaried && Number.isFinite(salary) ? salary : null,
    jobClassificationId: source.jobClassByPosition[contract.positionId] ?? null,
  });
  return amount ? { profileName: terms.profileName, amount } : null;
}
