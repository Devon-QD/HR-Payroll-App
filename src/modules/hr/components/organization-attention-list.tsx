"use client";

import Link from "next/link";
import { createElement } from "react";
import { CheckCircle2, FileWarning, Link2Off, ShieldCheck, UserMinus, UserX, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { holderName, type PersonEntry } from "@/src/modules/hr/lib/organization-cover";
import type {
  HierarchyHealthIssue,
  HierarchyHealthIssueKind,
  OrganizationHierarchyHealth,
} from "@/src/modules/hr/lib/organization-hierarchy-health";

type Group = {
  key: HierarchyHealthIssueKind | "NO_COVER";
  title: string;
  why: string;
  icon: LucideIcon;
  fix: string;
  /** Lower groups are suggestions, not gaps. */
  suggestion?: boolean;
};

const GROUPS: Group[] = [
  {
    key: "MISSING_REPORTS_TO",
    title: "No manager set",
    why: "Leave from these positions goes straight to HR.",
    icon: Link2Off,
    fix: "Set manager",
  },
  {
    key: "BROKEN_REPORTS_TO",
    title: "Reports to a removed position",
    why: "The manager position was deleted or switched off.",
    icon: Link2Off,
    fix: "Set manager",
  },
  {
    key: "VACANT_SUPERVISOR",
    title: "Manager's position is empty",
    why: "Leave goes to the next person up until it is filled.",
    icon: UserMinus,
    fix: "Open",
  },
  {
    key: "CONTRACT_SEAT_MISMATCH",
    title: "Contract and position disagree",
    why: "The chart follows the contract. Check the person's position.",
    icon: FileWarning,
    fix: "Open",
  },
  {
    key: "VACANT_POSITION",
    title: "Vacant positions",
    why: "Nobody holds these positions.",
    icon: UserX,
    fix: "Assign employee",
  },
  {
    key: "NO_COVER",
    title: "No backup approver",
    why: "If their approver is away, their leave goes to the next person up. Set a backup if that is not right.",
    icon: ShieldCheck,
    fix: "Set approval path",
    suggestion: true,
  },
];

type Row = { id: string; positionId: string; assignmentId?: string; title: string; detail: string };

export function organizationAttentionCount(health: OrganizationHierarchyHealth): number {
  return health.issues.filter((issue) => issue.kind !== "VACANT_POSITION").length;
}

/**
 * Needs attention tab: every gap in the structure, grouped, each with the
 * button that fixes it.
 */
export function OrganizationAttentionList({
  health,
  problems,
  withoutCover,
  canManage,
  onOpenPosition,
  onAssign,
  onOpenPath,
}: {
  health: OrganizationHierarchyHealth;
  /** Reporting circles, clashing rules, people without a position. */
  problems: { text: string; href: string | null }[];
  withoutCover: PersonEntry[];
  canManage: boolean;
  onOpenPosition: (positionId: string) => void;
  onAssign: (positionId: string) => void;
  onOpenPath: (input: { positionId: string; assignmentId: string }) => void;
}) {
  const rowsFor = (key: Group["key"]): Row[] =>
    key === "NO_COVER"
      ? withoutCover.map((entry) => ({
          id: entry.holder.assignmentId,
          positionId: entry.position.id,
          assignmentId: entry.holder.assignmentId,
          title: holderName(entry.holder),
          detail: `${entry.position.title} · approved by ${entry.approver?.name ?? "HR"}`,
        }))
      : health.issues
          .filter((issue: HierarchyHealthIssue) => issue.kind === key)
          .map((issue, index) => ({
            id: `${issue.positionId}-${index}`,
            positionId: issue.positionId,
            title: issue.positionTitle,
            detail: key === "CONTRACT_SEAT_MISMATCH" ? issue.detail : issue.departmentName,
          }));

  const groups = GROUPS.map((group) => ({ group, rows: rowsFor(group.key) })).filter((entry) => entry.rows.length);

  if (!groups.length && !problems.length) {
    return (
      <div className="nx-calm-card flex items-center gap-3 text-sm" data-testid="org-attention-empty">
        <CheckCircle2 className="size-5 text-success" aria-hidden />
        Nothing needs attention. Every position has a manager and everyone has a backup approver.
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="org-attention">
      {problems.length ? (
        <section className="nx-calm-card" aria-labelledby="attention-structure">
          <h2 id="attention-structure" className="text-[0.9375rem] font-semibold text-heading">
            Requests may not be routed <span className="font-normal text-muted-foreground tabular-nums">· {problems.length}</span>
          </h2>
          <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
            {problems.map((problem) => (
              <li key={problem.text} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="min-w-0">{problem.text}</span>
                {problem.href ? <Button nativeButton={false} size="sm" variant="outline" render={<Link href={problem.href} />}>Open</Button> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {groups.map(({ group, rows }) => (
        <section key={group.key} className="nx-calm-card" aria-labelledby={`attention-${group.key}`}>
          <div className="mb-3 flex items-start gap-2.5">
            <span
              className={
                group.suggestion
                  ? "flex size-7 shrink-0 items-center justify-center rounded-full bg-info/12 text-info-foreground"
                  : "flex size-7 shrink-0 items-center justify-center rounded-full bg-warning/12 text-warning-ink"
              }
              aria-hidden
            >
              {createElement(group.icon, { className: "size-4" })}
            </span>
            <div className="min-w-0">
              <h2 id={`attention-${group.key}`} className="text-[0.9375rem] font-semibold text-heading">
                {group.title} <span className="font-normal text-muted-foreground tabular-nums">· {rows.length}</span>
              </h2>
              <p className="text-xs text-muted-foreground">{group.why}</p>
            </div>
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-heading">{row.title}</span>
                  <span className="block text-xs text-muted-foreground">{row.detail}</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant={canManage && !group.suggestion && group.fix !== "Open" ? "default" : "outline"}
                  onClick={() =>
                    row.assignmentId
                      ? onOpenPath({ positionId: row.positionId, assignmentId: row.assignmentId })
                      : canManage && group.key === "VACANT_POSITION"
                        ? onAssign(row.positionId)
                        : onOpenPosition(row.positionId)
                  }
                >
                  {canManage ? group.fix : "Open"}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
