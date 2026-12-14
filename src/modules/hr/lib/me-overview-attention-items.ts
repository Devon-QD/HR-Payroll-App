import { attentionItemCountLabel } from "@/src/modules/hr/lib/attention-count";
import { dutyName } from "@/src/modules/hr/lib/duty-sign-off";
import type {
  SelfServiceLeaveBalanceSummary,
  SelfServiceVacationForfeitureWarning,
} from "@/src/modules/hr/data/get-self-service-profile-extras";

export type MeOverviewAttentionItem = {
  key: string;
  label: string;
  detail?: string;
  href: string;
};

/**
 * ESS Overview attention — pending acks, expiring file, leave, payslip.
 * Intentionally omits HR-only rows (file checklist incompleteness, onboarding,
 * offboarding, probation manage). Returns [] when quiet.
 */
export function buildMeOverviewAttentionItems(input: {
  pendingCorrespondenceCount?: number;
  /** Onboarding or exit tasks that are theirs to do. */
  lifecycleTasks?: { label: string; href: string }[];
  /** Duty forms waiting for their signature. */
  dutyForms?: { id: string; kind: string; about: string }[];
  expiringFileCount?: number;
  leaveBalances?: SelfServiceLeaveBalanceSummary[];
  vacationForfeitureWarning?: SelfServiceVacationForfeitureWarning | null;
  canRequestLeave?: boolean;
  /** Own payslip deep link — only pass when ESS may open /me/payslip. */
  mostRecentPayslipHref?: string | null;
  mostRecentPayslipPeriodLabel?: string | null;
  mostRecentPayslipIsPosted?: boolean;
}): MeOverviewAttentionItem[] {
  const items: MeOverviewAttentionItem[] = [];

  const pending = input.pendingCorrespondenceCount ?? 0;
  if (pending > 0) {
    items.push({
      key: "pending-acks",
      label: `${pending} letter${pending === 1 ? "" : "s"} to acknowledge`,
      detail: "Review and acknowledge on your employee file",
      href: "/me/documents",
    });
  }

  for (const form of input.dutyForms ?? []) {
    items.push({ key: `duty-${form.id}`, label: `Sign your ${dutyName(form.kind)}`, detail: form.about, href: `/me/duty/${form.id}` });
  }

  const tasks = input.lifecycleTasks ?? [];
  if (tasks.length > 0) {
    items.push({
      key: "lifecycle-tasks",
      label: tasks.length === 1 ? tasks[0]!.label : `${tasks.length} tasks for you`,
      detail: "Waiting in your To do",
      href: tasks.length === 1 ? tasks[0]!.href : "/notifications?type=lifecycle",
    });
  }

  const expiring = input.expiringFileCount ?? 0;
  if (expiring > 0) {
    items.push({
      key: "expiring-file",
      label: `${expiring} credential or training item${
        expiring === 1 ? "" : "s"
      } expiring soon`,
      detail: "Within 30 days — check your employee file",
      href: "/me/documents",
    });
  }

  const forfeiture = input.vacationForfeitureWarning;
  if (forfeiture) {
    items.push({
      key: "vacation-forfeiture",
      label: "Vacation balance may be forfeited",
      detail: forfeiture.message,
      href: "/me/leave",
    });
  } else if (input.canRequestLeave) {
    const balances = input.leaveBalances ?? [];
    const vacation =
      balances.find((row) => row.leaveTypeCode === "VAC") ?? balances[0];
    if (vacation) {
      const available = Number(vacation.availableBalance);
      if (Number.isFinite(available) && available > 0) {
        items.push({
          key: "leave-balance",
          label: `${vacation.availableBalance} ${vacation.leaveTypeName.toLowerCase()} day${
            available === 1 ? "" : "s"
          } available this year`,
          detail: "Request leave when you need time away",
          href: "/me/leave",
        });
      }
    }
  }

  if (input.mostRecentPayslipHref && input.mostRecentPayslipPeriodLabel) {
    items.push({
      key: "payslip",
      label: input.mostRecentPayslipIsPosted
        ? "Latest posted payslip"
        : "Payslip preview",
      detail: input.mostRecentPayslipPeriodLabel,
      href: input.mostRecentPayslipHref,
    });
  }

  return items;
}

export { attentionItemCountLabel };
