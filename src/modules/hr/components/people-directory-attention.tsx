import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import type { DataTableColumn, RowAction } from "@/src/components/app/collection";
import { formatDisplayDate } from "@/src/lib/format";
import { buildListFilterUrl } from "@/src/lib/list-filter-url";
import type { EmployeeDirectoryItem } from "@/src/modules/hr/data/get-employees";
import {
  type AttentionKind,
  type PeopleAttention,
} from "@/src/modules/hr/lib/people-attention";
import { isBoardMember } from "@/src/modules/hr/lib/staff-only";

/**
 * The Needs attention tab's issue list: each kind of open item with how many
 * people have it. Choosing one lists only them; choosing it again lists all.
 */
export function AttentionIssues({
  attention,
  issue,
  values,
}: {
  attention: PeopleAttention;
  issue: AttentionKind | undefined;
  values: Record<string, string | undefined>;
}) {
  if (attention.issues.length === 0) return null;
  return (
    <nav aria-label="What needs attention" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {attention.issues.map((entry) => {
        const active = entry.kind === issue;
        return (
          <Link
            key={entry.kind}
            href={buildListFilterUrl("/people", {
              ...values,
              issue: active ? undefined : entry.kind,
            })}
            aria-current={active ? "true" : undefined}
            data-testid="people-attention-issue"
            data-kind={entry.kind}
            className={cn(
              "flex min-h-12 items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors",
              active
                ? "border-primary bg-tint font-medium"
                : "border-border bg-card hover:bg-muted/40",
            )}
          >
            <span className="min-w-0 flex-1">{entry.label}</span>
            <span className="tabular-nums text-sm font-semibold">{entry.people}</span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          </Link>
        );
      })}
    </nav>
  );
}

const SHOWN_ITEMS = 3;

/** "Open items" column: each item links to the screen that settles it. */
export function attentionColumn(
  attention: PeopleAttention,
  issue: AttentionKind | undefined,
): DataTableColumn<EmployeeDirectoryItem> {
  return {
    id: "attention",
    header: "Open items",
    cell: (employee) => {
      const all = attention.items[employee.id] ?? [];
      const items = issue ? all.filter((item) => item.kind === issue) : all;
      const rest = items.length - SHOWN_ITEMS;
      return (
        <ul className="space-y-1 text-sm" data-testid="people-attention-items">
          {items.slice(0, SHOWN_ITEMS).map((item) => (
            <li key={`${item.kind}-${item.key}`} className="min-w-0">
              <Link
                href={item.href}
                className="relative z-[2] underline-offset-2 hover:underline"
              >
                {item.label}
              </Link>
              {item.overdue ? (
                <span className="ml-1.5 text-xs font-medium text-destructive">overdue</span>
              ) : item.due ? (
                <span className="ml-1.5 text-xs text-muted-foreground">
                  by {formatDisplayDate(item.due)}
                </span>
              ) : null}
              {item.detail ? (
                <span className="block text-xs text-muted-foreground">{item.detail}</span>
              ) : null}
            </li>
          ))}
          {rest > 0 ? (
            <li className="text-xs text-muted-foreground">and {rest} more</li>
          ) : null}
        </ul>
      );
    },
  };
}

const FORMER = new Set(["TERMINATED", "RETIRED", "INACTIVE"]);

/**
 * HR's ⋯ menu on a row. Only links to the screens that already do each job
 * (they check permission again); a former employee gets fewer.
 */
export function personActions(
  employee: EmployeeDirectoryItem,
  { canSeePayroll }: { canSeePayroll: boolean },
): RowAction[] {
  if (isBoardMember(employee.workforceCategory)) return [];
  const record = `/people/employees/${employee.id}`;
  if (FORMER.has(employee.employmentStatus)) {
    return [
      { key: "view", label: "View record", href: record },
      { key: "history", label: "History", href: `${record}/history` },
      { key: "documents", label: "Documents", href: `${record}/documents` },
      { key: "lifecycle", label: "Joining and leaving", href: `${record}/lifecycle` },
    ];
  }
  return [
    { key: "view", label: "View record", href: record },
    { key: "edit", label: "Edit details", href: `${record}/edit` },
    { key: "leave", label: "Request leave for them", href: `/people/leave/new?employeeId=${employee.id}`, separated: true },
    { key: "contracts", label: "Contracts", href: `${record}/contracts` },
    { key: "assets", label: "Equipment", href: `${record}/assets` },
    { key: "documents", label: "Documents", href: `${record}/documents` },
    { key: "appraisals", label: "Appraisals", href: `${record}/appraisals` },
    ...(canSeePayroll
      ? [{ key: "payroll", label: "Payroll", href: `/payroll/employees/${employee.id}` }]
      : []),
    { key: "lifecycle", label: "Joining and leaving", href: `${record}/lifecycle`, separated: true },
  ];
}
