import type { ContractMonitoringRecord } from "@/src/modules/hr/data/get-employment-contracts";
import { PROBATION_DECISIONS_FROM, probationDecisionHref } from "@/src/modules/hr/lib/probation-decision";
import { formatDisplayDate } from "@/src/lib/format";

/**
 * The contracts someone has to decide on, first on the Contracts page. The
 * same rules as Home's Needs you: a probation that ended or is about to with
 * nothing decided, and a contract ending within 90 days whose end is not yet
 * settled by a renewal or by the person leaving.
 */
export type ContractDecisionFacts = Pick<
  ContractMonitoringRecord,
  | "id"
  | "employeeId"
  | "employeeName"
  | "positionTitle"
  | "status"
  | "isCurrent"
  | "endDate"
  | "probationEndDate"
  | "daysUntilExpiry"
  | "daysUntilProbationEnd"
  | "probationCategory"
  | "endSettled"
>;

export type ContractDecision = {
  key: string;
  employeeId: string;
  employeeName: string;
  positionTitle: string;
  what: string;
  /** "7 days late", "In 3 days". */
  when: string;
  date: string;
  days: number;
  action: string;
  href: string;
};

const CONTRACT_WINDOW_DAYS = 90;

const dayCount = (days: number) => `${days} ${days === 1 ? "day" : "days"}`;

/** "7 days late", "Today", "Tomorrow", "In 20 days". */
export function decisionWhen(days: number): string {
  if (days < 0) return `${dayCount(-days)} late`;
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${dayCount(days)}`;
}

/** Under an end date: "In 20 days", then "In 5 months", and nothing once it is far off. */
export function endsIn(days: number | null): string | null {
  if (days === null) return null;
  if (days < 0) return `Ended ${dayCount(-days)} ago`;
  if (days <= 60) return decisionWhen(days);
  if (days <= 365) return `In ${Math.round(days / 30.4)} months`;
  return null;
}

/** Ended with nothing decided, since decisions could be recorded. */
function probationLate(contract: Pick<ContractDecisionFacts, "probationCategory" | "probationEndDate">): boolean {
  return contract.probationCategory === "ENDED" && (contract.probationEndDate ?? "") >= PROBATION_DECISIONS_FROM;
}

/** The register's Probation cell. */
export function probationText(
  contract: Pick<ContractDecisionFacts, "probationCategory" | "probationEndDate">,
): { text: string; late: boolean } {
  const date = contract.probationEndDate ? formatDisplayDate(contract.probationEndDate) : "";
  switch (contract.probationCategory) {
    case "CONFIRMED":
      return { text: "Confirmed", late: false };
    case "NO_PROBATION":
      return { text: "None", late: false };
    case "ENDED":
      return probationLate(contract) ? { text: "Ended, not decided", late: true } : { text: `Ended ${date}`, late: false };
    default:
      return { text: `Ends ${date}`, late: false };
  }
}

/** Longest late first, then soonest. */
export function contractsToDecide(contracts: readonly ContractDecisionFacts[]): ContractDecision[] {
  const decisions: ContractDecision[] = [];
  for (const contract of contracts) {
    if (!contract.isCurrent) continue;
    const person = {
      employeeId: contract.employeeId,
      employeeName: contract.employeeName,
      positionTitle: contract.positionTitle,
    };
    if (
      contract.status === "ACTIVE" &&
      contract.daysUntilProbationEnd !== null &&
      (contract.probationCategory === "ENDING_SOON" || probationLate(contract))
    ) {
      const days = contract.daysUntilProbationEnd;
      decisions.push({
        ...person,
        key: `probation-${contract.id}`,
        what: days < 0 ? "Probation ended, nothing decided" : "Probation ending",
        when: decisionWhen(days),
        date: `${days < 0 ? "Ended " : ""}${formatDisplayDate(contract.probationEndDate!)}`,
        days,
        action: "Decide",
        href: probationDecisionHref(contract.employeeId, contract.id),
      });
    }
    if (contract.daysUntilExpiry !== null && contract.daysUntilExpiry <= CONTRACT_WINDOW_DAYS && !contract.endSettled) {
      const days = contract.daysUntilExpiry;
      decisions.push({
        ...person,
        key: `contract-${contract.id}`,
        what: days < 0 ? "Contract ended, not renewed or closed" : "Contract ending",
        when: decisionWhen(days),
        date: `${days < 0 ? "Ended " : ""}${formatDisplayDate(contract.endDate!)}`,
        days,
        action: "Renew or let it end",
        href: `/people/employees/${contract.employeeId}/contracts/${contract.id}`,
      });
    }
  }
  return decisions.sort((a, b) => a.days - b.days || a.employeeName.localeCompare(b.employeeName));
}

/** Whether a contract matches what was typed: a name or a contract number. */
export function contractMatches(contract: { employeeName: string; contractNumber: string | null; employeeNumber: string }, typed: string): boolean {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = `${contract.employeeName} ${contract.contractNumber ?? ""} ${contract.employeeNumber}`.toLowerCase();
  return words.every((word) => text.includes(word));
}
