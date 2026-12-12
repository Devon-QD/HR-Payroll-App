import Link from "next/link";
import {
  CircleAlert,
  CircleCheck,
  ExternalLink,
  Upload,
  Wallet,
  Wrench,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import {
  DirectoryDesktopOnly,
  DirectoryListCard,
  DirectoryMobileList,
  HubAttentionStrip,
  HubEmptyState,
  HubPanel,
} from "@/src/components/layout/hub-ui";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { cn } from "@/lib/utils";
import { BOARD_MEMBER_UI } from "@/src/modules/hr/lib/workforce-category";
import {
  PAY_RUN_PAYEE_GROUP_OPTIONS,
  payRunPayeeGroupLabel,
  type PayRunPayeeGroupValue,
} from "@/src/modules/payroll/lib/pay-run-payee-group";
import {
  buildReadinessFixForwardGroups,
  employeePayrollSetupHref,
  isBankingReadinessIssue,
} from "@/src/modules/payroll/lib/payroll-readiness-fix-forward";
import type {
  PayrollReadinessData,
  PayrollReadinessRow,
} from "@/src/modules/payroll/lib/payroll-readiness-types";
import {
  fixableTaxProfileYear,
  taxProfileHref,
} from "@/src/modules/payroll/lib/tax-profile-year";
import { PAYSLIP_BATCH_PRINT_ACTION_LABEL } from "@/src/modules/payroll/lib/payslip-print";
import { PayrollHubHeaderActions } from "./payroll-section-chrome";

export type PayrollReadinessView = "all" | "ready" | "blocked";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function payrollHref(params: {
  payeeGroup?: PayRunPayeeGroupValue | null;
  view?: PayrollReadinessView | null;
}): string {
  const query = new URLSearchParams();
  if (params.payeeGroup) {
    query.set("payeeGroup", params.payeeGroup);
  }
  if (params.view && params.view !== "all") {
    query.set("view", params.view);
  }
  const encoded = query.toString();
  return encoded ? `/payroll?${encoded}` : "/payroll";
}

function PayeeGroupSwitcher({
  selected,
  view,
  groupCounts,
}: {
  selected: PayRunPayeeGroupValue | null;
  view: PayrollReadinessView;
  groupCounts: PayrollReadinessData["groupCounts"];
}) {
  const totalCount = groupCounts.reduce((sum, group) => sum + group.count, 0);
  const visibleGroups = PAY_RUN_PAYEE_GROUP_OPTIONS.filter((option) => {
    const count =
      groupCounts.find((group) => group.value === option.value)?.count ?? 0;
    return (
      option.value === "EMPLOYEE" ||
      option.value === "BOARD" ||
      count > 0
    );
  });

  const segments: Array<{
    value: PayRunPayeeGroupValue | null;
    label: string;
    count: number;
  }> = [
    { value: null, label: "All", count: totalCount },
    ...visibleGroups.map((option) => ({
      value: option.value,
      label: option.value === "EMPLOYEE" ? "Employees" : option.label,
      count:
        groupCounts.find((group) => group.value === option.value)?.count ?? 0,
    })),
  ];

  return (
    <div
      role="tablist"
      aria-label="Filter by payee group"
      className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border/70 bg-muted/30 p-1"
    >
      {segments.map((segment) => {
        const active = selected === segment.value;
        const isBoard = segment.value === "BOARD";

        return (
          <Link
            key={segment.label}
            href={payrollHref({
              payeeGroup: segment.value,
              view,
            })}
            role="tab"
            aria-selected={active}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 py-2 text-sm transition-colors",
              active
                ? isBoard
                  ? cn(BOARD_MEMBER_UI.button, "shadow-none")
                  : "bg-background font-medium text-foreground shadow-xs"
                : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
            )}
          >
            <span>{segment.label}</span>
            <span
              className={cn(
                "tabular-nums text-xs",
                active
                  ? isBoard
                    ? "text-white/80"
                    : "text-muted-foreground"
                  : "text-muted-foreground/80",
              )}
            >
              {segment.count}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function ReadinessViewSwitcher({
  selected,
  payeeGroup,
  readyCount,
  notReadyCount,
  totalCount,
}: {
  selected: PayrollReadinessView;
  payeeGroup: PayRunPayeeGroupValue | null;
  readyCount: number;
  notReadyCount: number;
  totalCount: number;
}) {
  const segments = [
    { value: "all" as const, label: "All", count: totalCount },
    { value: "ready" as const, label: "Ready", count: readyCount },
    {
      value: "blocked" as const,
      label: "Needs attention",
      count: notReadyCount,
    },
  ];

  return (
    <div
      role="tablist"
      aria-label="Filter by payroll readiness"
      className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border/70 bg-muted/30 p-1"
    >
      {segments.map((segment) => {
        const active = selected === segment.value;

        return (
          <Link
            key={segment.value}
            href={payrollHref({
              payeeGroup,
              view: segment.value,
            })}
            role="tab"
            aria-selected={active}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 py-2 text-sm transition-colors",
              active
                ? segment.value === "blocked"
                  ? "bg-destructive text-destructive-foreground shadow-xs"
                  : "bg-background font-medium text-foreground shadow-xs"
                : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
            )}
          >
            <span>{segment.label}</span>
            <span
              className={cn(
                "tabular-nums text-xs",
                active
                  ? segment.value === "blocked"
                    ? "text-destructive-foreground/80"
                    : "text-muted-foreground"
                  : "text-muted-foreground/80",
              )}
            >
              {segment.count}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function AttentionChip({
  href,
  label: chipLabel,
  count,
  active = false,
}: {
  href: string;
  label: string;
  count: number;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
        active
          ? "border-warning/40 bg-warning/15 font-medium text-warning-foreground"
          : "border-warning/40 bg-background/60 text-warning-foreground hover:bg-warning/10",
      )}
    >
      <span>{chipLabel}</span>
      <span className="tabular-nums opacity-80">{count}</span>
    </Link>
  );
}

function ReadinessStatusBadge({ row }: { row: PayrollReadinessRow }) {
  // Warnings don't block payment, but a plain green tick next to
  // "BIR number missing" reads as "nothing to do". Say both.
  if (row.isReady && row.softWarnings.length > 0) {
    return (
      <Badge variant="warning" title="Can be paid. Fix the warnings when you can.">
        <CircleAlert />
        Ready · {row.softWarnings.length}{" "}
        {row.softWarnings.length === 1 ? "warning" : "warnings"}
      </Badge>
    );
  }

  if (row.isReady) {
    return (
      <Badge variant="success">
        <CircleCheck />
        Ready
      </Badge>
    );
  }

  return (
    <Badge variant="destructive" title="Excluded from pay runs until fixed.">
      <CircleAlert />
      Blocked
    </Badge>
  );
}

function IssueChips({
  issues,
  tone,
  fixHref,
  taxProfileEmployeeId,
}: {
  issues: string[];
  tone: "blocking" | "soft";
  /** When set, blocking chips deep-link to the person's payroll setup. */
  fixHref?: string | null;
  /** When set, missing-TD1 chips open this person's form for that year. */
  taxProfileEmployeeId?: string | null;
}) {
  if (issues.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {issues.map((issue) => {
        const className = cn(
          "inline-flex max-w-full rounded-md border px-2 py-1 text-xs leading-snug break-words",
          tone === "blocking"
            ? "border-warning/30 bg-warning/10 text-warning-foreground"
            : "border-border bg-muted/40 text-muted-foreground",
        );

        if (tone === "blocking" && fixHref) {
          return (
            <Link
              key={issue}
              href={fixHref}
              className={cn(className, "hover:underline")}
              title="Open payroll setup"
            >
              {issue}
            </Link>
          );
        }

        const taxProfileYear = taxProfileEmployeeId
          ? fixableTaxProfileYear(issue)
          : null;
        if (taxProfileEmployeeId && taxProfileYear != null) {
          return (
            <Link
              key={issue}
              href={taxProfileHref(taxProfileEmployeeId, taxProfileYear)}
              className={cn(className, "hover:underline")}
              title={`Open the ${taxProfileYear} tax profile`}
            >
              {issue}
            </Link>
          );
        }

        return (
          <span key={issue} className={className}>
            {issue}
          </span>
        );
      })}
    </div>
  );
}

function ReadinessFixForwardPanel({
  groups,
  canImportPaymentInstructions,
}: {
  groups: ReturnType<typeof buildReadinessFixForwardGroups>;
  canImportPaymentInstructions: boolean;
}) {
  if (groups.length === 0) {
    return null;
  }

  const bankingGroups = groups.filter((group) => group.id === "banking");
  const bankingPeople = new Set(
    bankingGroups.flatMap((group) => group.employeeIds),
  ).size;
  const showBulkImport =
    canImportPaymentInstructions && bankingPeople > 0;

  return (
    <HubPanel className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Wrench className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div>
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              Fix forward
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Blockers grouped by issue — open a person to fix, or bulk-import
              payment instructions when banking is the gap.
            </p>
          </div>
        </div>
        {showBulkImport ? (
          <Button
            nativeButton={false}
            size="sm"
            render={
              <Link href="/payroll/payment-instructions/import" />
            }
          >
            <Upload />
            Bulk import payment instructions
            <span className="tabular-nums opacity-80">({bankingPeople})</span>
          </Button>
        ) : null}
      </div>

      <ul className="space-y-3">
        {groups.map((group) => (
          <li
            key={`${group.id}:${group.issue}`}
            className="flex flex-wrap items-start justify-between gap-3 border-t border-border/60 pt-3 first:border-t-0 first:pt-0"
          >
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {group.label}
              </p>
              <p className="text-sm">{group.issue}</p>
              <p className="text-xs text-muted-foreground">
                {group.count} payee{group.count === 1 ? "" : "s"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {group.sampleFixHref ? (
                <Button
                  nativeButton={false}
                  size="sm"
                  variant="outline"
                  render={<Link href={group.sampleFixHref} />}
                >
                  <ExternalLink />
                  Fix setup
                </Button>
              ) : null}
              {group.id === "banking" &&
              canImportPaymentInstructions &&
              group.bulkHref ? (
                <Button
                  nativeButton={false}
                  size="sm"
                  variant="outline"
                  render={<Link href={group.bulkHref} />}
                >
                  <Upload />
                  {group.bulkLabel ?? "Bulk import"}
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </HubPanel>
  );
}

export function PayrollReadinessDirectory({
  data,
  payeeGroup = null,
  view = "all",
  canManage,
  canImportPaymentInstructions = false,
}: {
  data: PayrollReadinessData;
  payeeGroup?: PayRunPayeeGroupValue | null;
  view?: PayrollReadinessView;
  canManage: boolean;
  /** When true, promote `/payroll/payment-instructions/import` for banking blockers. */
  canImportPaymentInstructions?: boolean;
}) {
  const groupLabel = payRunPayeeGroupLabel(payeeGroup);
  const printHref =
    payeeGroup == null
      ? "/payroll/print/ready"
      : `/payroll/print/ready?payeeGroup=${payeeGroup}`;
  const peopleNoun =
    payeeGroup === "BOARD"
      ? "board members"
      : payeeGroup
        ? (groupLabel?.toLowerCase() ?? "people")
        : "people";

  const filteredRows =
    view === "ready"
      ? data.rows.filter((row) => row.isReady)
      : view === "blocked"
        ? data.rows.filter((row) => !row.isReady)
        : data.rows;

  const filterMessage =
    view === "ready"
      ? `Showing ${peopleNoun} ready for a pay run.`
      : view === "blocked"
        ? `Showing ${peopleNoun} blocked until setup issues are fixed.`
        : payeeGroup
          ? `Showing ${peopleNoun}.`
          : null;

  const fixForwardGroups = buildReadinessFixForwardGroups(data.rows);
  const showFixForward =
    data.notReadyCount > 0 && (view === "blocked" || view === "all");
  const bankingBlockedCount = new Set(
    fixForwardGroups
      .filter((group) => group.id === "banking")
      .flatMap((group) => group.employeeIds),
  ).size;

  const overflowItems: OverflowMenuItem[] = [
    ...(data.readyCount > 0
      ? [
          {
            key: "print-ready",
            label: `${PAYSLIP_BATCH_PRINT_ACTION_LABEL}${
              groupLabel ? ` · ${groupLabel}` : ""
            }`,
            href: printHref,
          },
        ]
      : []),
    ...(canImportPaymentInstructions && bankingBlockedCount > 0
      ? [
          {
            key: "import-payment-instructions",
            label: "Bulk import payment instructions",
            href: "/payroll/payment-instructions/import",
          },
        ]
      : []),
  ];

  return (
    <>
      {overflowItems.length > 0 ? (
        <PayrollHubHeaderActions>
          <PageActionsEnd>
            <OverflowMenu
              label="Payroll readiness actions"
              items={overflowItems}
            />
          </PageActionsEnd>
        </PayrollHubHeaderActions>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <ReadinessViewSwitcher
          selected={view}
          payeeGroup={payeeGroup}
          readyCount={data.readyCount}
          notReadyCount={data.notReadyCount}
          totalCount={data.rows.length}
        />
        <PayeeGroupSwitcher
          selected={payeeGroup}
          view={view}
          groupCounts={data.groupCounts}
        />
      </div>

      {data.notReadyCount > 0 && view !== "blocked" ? (
        <HubAttentionStrip className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-medium">Needs attention</span>
          <AttentionChip
            href={payrollHref({ payeeGroup, view: "blocked" })}
            label="Blocked from payroll"
            count={data.notReadyCount}
            active={false}
          />
          {canImportPaymentInstructions && bankingBlockedCount > 0 ? (
            <AttentionChip
              href="/payroll/payment-instructions/import"
              label="Banking blockers · import"
              count={bankingBlockedCount}
            />
          ) : null}
        </HubAttentionStrip>
      ) : null}

      {showFixForward ? (
        <ReadinessFixForwardPanel
          groups={fixForwardGroups}
          canImportPaymentInstructions={canImportPaymentInstructions}
        />
      ) : null}

      {filterMessage ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4 text-sm">
          <p className="text-muted-foreground">{filterMessage}</p>
          {view !== "all" ? (
            <Link
              href={payrollHref({ payeeGroup, view: "all" })}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Clear filter
            </Link>
          ) : null}
        </div>
      ) : null}

      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wallet className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              {groupLabel ? `${groupLabel} readiness` : "Readiness"}
            </h2>
            <span className="text-xs tabular-nums text-muted-foreground">
              {filteredRows.length}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Ready ·{" "}
            <span className="font-medium tabular-nums text-foreground">
              {data.readyCount}
            </span>
            <span className="mx-1.5 text-border">·</span>
            Blocked ·{" "}
            <span className="font-medium tabular-nums text-foreground">
              {data.notReadyCount}
            </span>
          </p>
        </div>

        {filteredRows.length === 0 ? (
          <HubEmptyState
            message={
              view !== "all" || payeeGroup
                ? "No payees match this filter."
                : `No active ${peopleNoun} found.`
            }
          />
        ) : (
          <>
            <DirectoryMobileList>
              {filteredRows.map((row) => {
                const setupHref = `/payroll/employees/${row.employeeId}`;
                const isBoard = row.workforceCategory === "BOARD";

                return (
                  <DirectoryListCard
                    key={row.employeeId}
                    href={setupHref}
                    title={row.displayName}
                    subtitle={[
                      isBoard ? "Board" : row.employeeNumber,
                      isBoard
                        ? (row.departmentName ?? "Board")
                        : (row.departmentName ?? "Unassigned"),
                      row.payFrequency
                        ? label(row.payFrequency)
                        : "Pay frequency not set",
                    ].join(" · ")}
                    meta={
                      row.blockingIssues[0] ??
                      row.softWarnings[0] ??
                      (row.paymentMethod
                        ? label(row.paymentMethod)
                        : "Payment method not set")
                    }
                    badges={<ReadinessStatusBadge row={row} />}
                  />
                );
              })}
            </DirectoryMobileList>

            <DirectoryDesktopOnly>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[960px] text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-3 font-medium">Person</th>
                      <th className="px-3 py-3 font-medium">Department</th>
                      <th className="px-3 py-3 font-medium">Pay setup</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-3 py-3 font-medium">Issues</th>
                      <th className="px-3 py-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredRows.map((row) => {
                      const setupHref = `/payroll/employees/${row.employeeId}`;
                      const payslipHref = `${setupHref}/payslip?from=payroll`;
                      const isBoard = row.workforceCategory === "BOARD";

                      return (
                        <tr
                          key={row.employeeId}
                          className="group hover:bg-muted/20"
                        >
                          <td className="px-3 py-4">
                            <Link
                              href={setupHref}
                              className="font-medium hover:underline"
                            >
                              {row.displayName}
                            </Link>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {isBoard ? (
                                <Badge
                                  variant="outline"
                                  className={BOARD_MEMBER_UI.badge}
                                >
                                  Board
                                </Badge>
                              ) : (
                                <>
                                  <Badge variant="outline">
                                    {row.employeeNumber}
                                  </Badge>
                                  {row.workforceCategoryLabel ? (
                                    <Badge variant="outline">
                                      {row.workforceCategoryLabel}
                                    </Badge>
                                  ) : null}
                                </>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-4 text-muted-foreground">
                            {isBoard
                              ? (row.departmentName ?? "Board")
                              : (row.departmentName ?? "Unassigned")}
                          </td>
                          <td className="px-3 py-4">
                            <p>
                              {row.payFrequency
                                ? label(row.payFrequency)
                                : "Frequency not set"}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {row.paymentMethod
                                ? label(row.paymentMethod)
                                : "Method not set"}
                            </p>
                          </td>
                          <td className="px-3 py-4">
                            <ReadinessStatusBadge row={row} />
                          </td>
                          <td className="px-3 py-4">
                            {!row.isReady && row.blockingIssues.length > 0 ? (
                              <IssueChips
                                issues={row.blockingIssues}
                                tone="blocking"
                                fixHref={
                                  canManage
                                    ? employeePayrollSetupHref(row.employeeId)
                                    : null
                                }
                              />
                            ) : row.softWarnings.length > 0 ? (
                              <IssueChips
                                issues={row.softWarnings}
                                tone="soft"
                                taxProfileEmployeeId={
                                  canManage ? row.employeeId : null
                                }
                              />
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-3 py-4 text-right">
                            <OverflowMenu
                              label={`Actions for ${row.displayName}`}
                              testId={`payroll-row-${row.employeeId}`}
                              items={[
                                {
                                  key: "payslip",
                                  label: "Payslip",
                                  href: payslipHref,
                                },
                                ...(canManage
                                  ? [
                                      {
                                        key: "setup",
                                        label: row.isReady
                                          ? "Setup"
                                          : "Fix setup",
                                        href: setupHref,
                                      },
                                      ...(canImportPaymentInstructions &&
                                      row.blockingIssues.some(
                                        isBankingReadinessIssue,
                                      )
                                        ? [
                                            {
                                              key: "import-payment",
                                              label:
                                                "Bulk import payment instructions",
                                              href: "/payroll/payment-instructions/import",
                                            },
                                          ]
                                        : []),
                                    ]
                                  : []),
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </DirectoryDesktopOnly>
          </>
        )}
      </section>
    </>
  );
}
