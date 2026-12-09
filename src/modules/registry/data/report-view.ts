import { todayIsoDate } from "@/src/lib/today";
import { ownerNames } from "@/src/modules/registry/data/governance-view";
import type { RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { DECISION_OUTCOME_LABELS, coerceOutcome } from "@/src/modules/registry/lib/registry-rules";
import { registryReport } from "@/src/modules/registry/services/registry-governance";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The report period from ?from=&to= (defaults to the year to date). */
export function reportPeriod(params: { from?: string; to?: string }): { from: string; to: string } {
  const today = todayIsoDate();
  let from = params.from && ISO.test(params.from) ? params.from : `${today.slice(0, 4)}-01-01`;
  let to = params.to && ISO.test(params.to) ? params.to : today;
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

export type ReportSection = { title: string; rows: { label: string; value: number }[] };

export async function buildReport(viewer: RegistryViewer, from: string, to: string): Promise<ReportSection[]> {
  const report = await registryReport(viewer, new Date(`${from}T00:00:00Z`), new Date(`${to}T00:00:00Z`));
  const names = await ownerNames(
    viewer.organizationId,
    report.overdueActionsByOwner.map((row) => row.ownerUserId),
    report.overdueActionsByOwner.map((row) => row.ownerDepartmentId),
  );
  const c = report.correspondence;
  return [
    { title: "References issued", rows: report.issuedByType.map((row) => ({ label: row.typeName, value: row.count })) },
    {
      title: "Correspondence",
      rows: [
        { label: "Incoming", value: c.incoming },
        { label: "Outgoing", value: c.outgoing },
        { label: "Internal", value: c.internal },
        { label: "Replied on time", value: c.answeredOnTime },
        { label: "Replied late", value: c.answeredLate },
        { label: "Awaiting reply (now)", value: c.awaiting },
        { label: "Reply overdue (now)", value: c.overdue },
      ],
    },
    {
      title: "Decisions",
      rows: report.decisionsByOutcome.map((row) => {
        const outcome = coerceOutcome(row.outcome);
        return { label: outcome ? DECISION_OUTCOME_LABELS[outcome] : "No outcome yet", value: row.count };
      }),
    },
    {
      title: "Actions",
      rows: [
        { label: "Open (now)", value: report.actions.open },
        { label: "Overdue (now)", value: report.actions.overdue },
        { label: "Completed in the period", value: report.actions.doneInPeriod },
        { label: "Completed late", value: report.actions.doneLate },
      ],
    },
    {
      title: "Overdue actions by owner",
      rows: report.overdueActionsByOwner.map((row) => ({
        label:
          [row.ownerUserId ? names.user.get(row.ownerUserId) ?? "Former user" : null, row.ownerDepartmentId ? names.department.get(row.ownerDepartmentId) : null]
            .filter(Boolean)
            .join(" · ") || "No owner",
        value: row.count,
      })),
    },
  ];
}
