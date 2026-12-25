import Link from "next/link";
import { ArrowRight, ChevronDown, Plus } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { OverflowMenu, type OverflowMenuItem } from "@/src/components/overflow-menu";
import type { NextPayRun } from "@/src/modules/payroll/data/get-next-pay-run";
import {
  PAY_RUN_PAYEE_GROUP_OPTIONS,
  payRunPayeeGroupLabel,
  type PayRunPayeeGroupValue,
} from "@/src/modules/payroll/lib/pay-run-payee-group";
import { PAYSLIP_BATCH_PRINT_ACTION_LABEL } from "@/src/modules/payroll/lib/payslip-print";
import { isBankingReadinessIssue } from "@/src/modules/payroll/lib/payroll-readiness-fix-forward";
import { readinessGroups, type ReadinessGroup, type ReadinessGroupEntry } from "@/src/modules/payroll/lib/payroll-readiness-groups";
import type { PayrollReadinessData, PayrollReadinessRow } from "@/src/modules/payroll/lib/payroll-readiness-types";
import { readinessState, type PayrollReadinessState, type PayrollReadinessView } from "@/src/modules/payroll/lib/payroll-readiness-view";

import { CountTile } from "./count-tile";
import { PayrollHubHeaderActions } from "./payroll-section-chrome";
import { SegmentLinks } from "./segment-links";

const IMPORT_HREF = "/payroll/payment-instructions/import";
/** People shown before "Show the other 5". */
const FIRST = 4;

const STATES: Array<{ key: PayrollReadinessState; label: string; hint: string; tone: string }> = [
  { key: "blocked", label: "Can't be paid", hint: "Fix before the run", tone: "text-destructive" },
  { key: "check", label: "To check", hint: "Can be paid as they are", tone: "text-foreground" },
  { key: "ready", label: "Ready", hint: "Nothing to do", tone: "text-success" },
];

function payrollHref(payeeGroup: PayRunPayeeGroupValue | null, view: PayrollReadinessView): string {
  const query = new URLSearchParams();
  if (payeeGroup) query.set("payeeGroup", payeeGroup);
  if (view !== "all") query.set("view", view);
  const encoded = query.toString();
  return encoded ? `/payroll?${encoded}` : "/payroll";
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join("");

function PersonLine({ entry, canManage }: { entry: ReadinessGroupEntry<PayrollReadinessRow>; canManage: boolean }) {
  const { row, issue, fix } = entry;
  const place = row.departmentName ?? (row.workforceCategory === "BOARD" ? "Board" : row.workforceCategoryLabel);
  return (
    <li className="flex min-h-14 items-center gap-3 py-1.5">
      <Avatar className="size-8 shrink-0" aria-hidden>
        <AvatarFallback className="text-xs">{initials(row.displayName)}</AvatarFallback>
      </Avatar>
      <span className="min-w-0 flex-1 text-sm">
        <Link href={`/payroll/employees/${row.employeeId}`} className="font-semibold hover:underline">
          {row.displayName}
        </Link>
        {place ? <span className="text-muted-foreground"> {place}</span> : null}
        {issue ? <span className="block text-xs text-muted-foreground">{issue}</span> : null}
      </span>
      {fix && canManage ? (
        <Button nativeButton={false} variant="outline" className="shrink-0" render={<Link href={fix.href} aria-label={`${fix.label}: ${row.displayName}`} />}>
          {fix.label}
        </Button>
      ) : null}
      <OverflowMenu
        label={`Actions for ${row.displayName}`}
        items={[
          { key: "payslip", label: "Payslip", href: `/payroll/employees/${row.employeeId}/payslip?from=payroll` },
          ...(canManage ? [{ key: "setup", label: "Setup", href: `/payroll/employees/${row.employeeId}` }] : []),
        ]}
      />
    </li>
  );
}

function ProblemGroup({ group, open, canManage }: { group: ReadinessGroup<PayrollReadinessRow>; open: boolean; canManage: boolean }) {
  const [first, rest] = group.entries.length > FIRST + 1 ? [group.entries.slice(0, FIRST), group.entries.slice(FIRST)] : [group.entries, []];
  return (
    <details open={open} className="group/problem border-t border-border first:border-t-0" data-testid={`readiness-group-${group.key}`}>
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 outline-none hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5 [&::-webkit-details-marker]:hidden">
        <CountTile tone={group.tone} count={group.entries.length} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-heading">{group.title}</span>
          <span className="block text-xs text-muted-foreground">
            {group.tone === "ready" ? `${group.entries.length} ${group.entries.length === 1 ? "person" : "people"}. ` : ""}
            {group.hint}
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open/problem:rotate-180" aria-hidden />
      </summary>
      <div className="px-4 pb-3 sm:pr-5 sm:pl-17">
        <ul role="list" className="divide-y divide-border border-t border-border">
          {first.map((entry) => <PersonLine key={entry.row.employeeId} entry={entry} canManage={canManage} />)}
        </ul>
        {rest.length > 0 ? (
          <details className="group/rest border-t border-border">
            <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring group-open/rest:hidden [&::-webkit-details-marker]:hidden">
              Show the other {rest.length}
            </summary>
            <ul role="list" className="divide-y divide-border">
              {rest.map((entry) => <PersonLine key={entry.row.employeeId} entry={entry} canManage={canManage} />)}
            </ul>
          </details>
        ) : null}
      </div>
    </details>
  );
}

function NextRunButton({ run, className }: { run: NextPayRun; className?: string }) {
  return (
    <Button nativeButton={false} className={className} render={<Link href={run.href} />}>
      {run.open ? <ArrowRight /> : <Plus />}
      {run.open ? `Open the ${run.month} run` : `Start the ${run.month} run`}
    </Button>
  );
}

/** Who can be paid in the next pay run, and what to fix, by problem. */
export function PayrollReadinessDirectory({
  data,
  payeeGroup = null,
  view = "all",
  canManage,
  canImportPaymentInstructions = false,
  nextRun = null,
}: {
  data: PayrollReadinessData;
  payeeGroup?: PayRunPayeeGroupValue | null;
  view?: PayrollReadinessView;
  canManage: boolean;
  /** Offer the bulk import when bank details stop someone being paid. */
  canImportPaymentInstructions?: boolean;
  /** Set for people who may start or open pay runs. */
  nextRun?: NextPayRun | null;
}) {
  const groupLabel = payRunPayeeGroupLabel(payeeGroup);
  const groups = readinessGroups(data.rows, view);
  const countOf = (state: PayrollReadinessState) => data.rows.filter((row) => readinessState(row) === state).length;
  const groupCount = (value: string) => data.groupCounts.find((group) => group.value === value)?.count ?? 0;
  const bankingBlocked = data.rows.some((row) => !row.isReady && row.blockingIssues.some(isBankingReadinessIssue));
  // Open what needs doing: who can't be paid, and the first thing to check.
  const openKeys = new Set([
    ...groups.filter((group) => group.tone === "blocked").map((group) => group.key),
    ...groups.filter((group) => group.tone === "check").slice(0, 1).map((group) => group.key),
    ...(view !== "all" && groups.length === 1 ? [groups[0]!.key] : []),
  ]);
  const problems = groups.filter((group) => group.tone !== "ready");
  const ready = groups.find((group) => group.tone === "ready");

  const overflowItems: OverflowMenuItem[] = [
    ...(data.readyCount > 0
      ? [
          {
            key: "print-ready",
            label: `${PAYSLIP_BATCH_PRINT_ACTION_LABEL}${groupLabel ? ` · ${groupLabel}` : ""}`,
            href: payeeGroup ? `/payroll/print/ready?payeeGroup=${payeeGroup}` : "/payroll/print/ready",
          },
        ]
      : []),
    ...(canImportPaymentInstructions && bankingBlocked
      ? [{ key: "import-payment-instructions", label: "Bulk import payment instructions", href: IMPORT_HREF }]
      : []),
  ];

  return (
    <>
      {overflowItems.length > 0 || nextRun ? (
        <PayrollHubHeaderActions>
          <PageActionsEnd>
            {nextRun ? <NextRunButton run={nextRun} className="max-md:hidden" /> : null}
            {overflowItems.length > 0 ? <OverflowMenu label="Payroll readiness actions" items={overflowItems} /> : null}
          </PageActionsEnd>
        </PayrollHubHeaderActions>
      ) : null}

      <SegmentLinks
        label="Show by group"
        items={[
          {
            key: "everyone",
            label: "Everyone",
            count: data.groupCounts.reduce((sum, group) => sum + group.count, 0),
            href: payrollHref(null, view),
            active: payeeGroup == null,
          },
          ...PAY_RUN_PAYEE_GROUP_OPTIONS.filter(
            (option) => option.value === "EMPLOYEE" || option.value === "BOARD" || groupCount(option.value) > 0,
          ).map((option) => ({
            key: option.value,
            label: option.label,
            count: groupCount(option.value),
            href: payrollHref(option.value, view),
            active: payeeGroup === option.value,
          })),
        ]}
      />

      {/* Each figure shows only its people; pressing it again shows everyone. */}
      <nav aria-label="Show by readiness" className="grid grid-cols-3 divide-x divide-border overflow-hidden rounded-xl border border-border bg-card">
        {STATES.map((state) => {
          const active = view === state.key;
          return (
            <Link
              key={state.key}
              href={payrollHref(payeeGroup, active ? "all" : state.key)}
              scroll={false}
              aria-current={active ? "true" : undefined}
              className={cn(
                "min-w-0 px-3 py-3 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5 sm:py-4",
                active && "bg-muted shadow-[inset_0_-2px_0_var(--primary)]",
              )}
            >
              <span className="block text-xs text-muted-foreground">{state.label}</span>
              <span className={cn("block text-xl font-bold tabular-nums", state.tone)} data-count>{countOf(state.key)}</span>
              <span className="hidden text-xs text-muted-foreground sm:block">{active ? "Press again for everyone" : state.hint}</span>
            </Link>
          );
        })}
      </nav>

      {problems.length > 0 ? (
        <section aria-label="What to fix, by problem" className="overflow-hidden rounded-xl border border-border bg-card" data-testid="readiness-problems">
          <h2 className="border-b border-border px-4 py-3.5 text-base font-semibold text-heading sm:px-5">What to fix, by problem</h2>
          {problems.map((group) => <ProblemGroup key={group.key} group={group} open={openKeys.has(group.key)} canManage={canManage} />)}
        </section>
      ) : null}
      {ready ? (
        <section aria-label="Ready" className="overflow-hidden rounded-xl border border-border bg-card">
          <ProblemGroup group={ready} open={openKeys.has(ready.key)} canManage={canManage} />
        </section>
      ) : null}
      {groups.length === 0 ? <HubEmptyState message={view !== "all" || payeeGroup ? "Nobody matches this choice." : "No active people found."} /> : null}

      {nextRun ? <NextRunButton run={nextRun} className="w-full md:hidden" /> : null}
    </>
  );
}
