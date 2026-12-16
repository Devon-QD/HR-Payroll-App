import type { Metadata } from "next";
import { leavePayStepsText } from "@/src/modules/payroll/lib/leave-pay-steps";
import Link from "next/link";
import { CalendarDays, FileCheck2, Plus, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
import { DataTable } from "@/src/components/app/collection";
import {
  parseSortOrder,
  sortRows,
  type ListUrlState,
} from "@/src/lib/collection-url";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { getLeaveTypes } from "@/src/modules/hr/data/get-leave-types";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { LEAVE_TYPE_CATEGORY_OPTIONS } from "@/src/modules/hr/lib/infer-leave-type-category";

function categoryLabel(category: string): string {
  return (
    LEAVE_TYPE_CATEGORY_OPTIONS.find((option) => option.value === category)
      ?.label ?? category
  );
}

export const metadata: Metadata = {
  title: "Leave Types",
};

export const dynamic = "force-dynamic";

type LeaveTypeRow = Awaited<ReturnType<typeof getLeaveTypes>>[number];

const SORT_ACCESSORS: Record<string, (row: LeaveTypeRow) => string | number> = {
  name: (row) => row.name,
  notice: (row) => row.minimumNoticeDays,
  balances: (row) => row.employeeBalanceCount,
};

export default async function LeaveTypesPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; order?: string }>;
}) {
  const [, params] = await Promise.all([
    requireLeaveManageAccess(),
    searchParams,
  ]);

  const leaveTypes = await getLeaveTypes();
  const sortField =
    params.sort && params.sort in SORT_ACCESSORS ? params.sort : undefined;
  const sortOrder = parseSortOrder(params.order);
  const sorted = sortField
    ? sortRows(leaveTypes, SORT_ACCESSORS[sortField], sortOrder)
    : leaveTypes;
  const listUrl: ListUrlState = {
    basePath: "/people/leave/types",
    params: { sort: sortField, order: sortField ? sortOrder : undefined },
  };

  return (
    <SettingsSectionChrome
      title="Leave types"
      description="Configure the leave categories, balance requirements and supporting-document rules used throughout the platform."
      actions={
        <Button
          nativeButton={false}
          render={<Link href="/people/leave/types/new" />}
        >
          <Plus />
          New leave type
        </Button>
      }
    >
      <HubMetricGrid columns={3}>
        <HubMetricTile
          label="Leave types"
          value={leaveTypes.length}
          icon={CalendarDays}
        />
        <HubMetricTile
          label="Active"
          value={leaveTypes.filter((leaveType) => leaveType.isActive).length}
          icon={ShieldCheck}
        />
        <HubMetricTile
          label="Requires balance"
          value={
            leaveTypes.filter((leaveType) => leaveType.requiresBalance).length
          }
          icon={FileCheck2}
        />
      </HubMetricGrid>

      <section>
        <div className="mb-4 flex items-center gap-2">
          <CalendarDays className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Configured leave
          </h2>
        </div>

        <DataTable
          caption="Configured leave types"
          rows={sorted}
          getRowId={(leaveType) => leaveType.id}
          rowHref={(leaveType) => `/people/leave/types/${leaveType.id}`}
          rowLabel={(leaveType) => `Open ${leaveType.name}`}
          url={listUrl}
          sort={{ field: sortField, order: sortOrder }}
          empty={<HubEmptyState message="No leave types have been configured." />}
          columns={[
            {
              id: "name",
              header: "Leave type",
              sortKey: "name",
              cell: (leaveType) => (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{leaveType.name}</p>
                    <Badge variant="outline">{leaveType.code}</Badge>
                    <Badge variant="outline">
                      {categoryLabel(leaveType.category)}
                    </Badge>
                    <Badge variant={activeStateBadgeVariant(leaveType.isActive)}>
                      {leaveType.isActive ? "Active" : "Inactive"}
                    </Badge>
                    <Badge variant="secondary">
                      {leaveType.isPaid ? "Paid" : "Unpaid"}
                    </Badge>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {leaveType.description ?? "No description provided."}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="size-4" />
                      {leaveType.entitlementRuleCount} entitlement rule
                      {leaveType.entitlementRuleCount === 1 ? "" : "s"}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <FileCheck2 className="size-4" />
                      {leaveType.requiresDocument
                        ? `Document required${
                            leaveType.documentRequiredAfter
                              ? ` after ${leaveType.documentRequiredAfter} days`
                              : ""
                          }`
                        : "No document required"}
                    </span>
                  </div>
                </>
              ),
            },
            {
              id: "notice",
              header: "Notice",
              sortKey: "notice",
              nowrap: true,
              cell: (leaveType) =>
                `${leaveType.minimumNoticeDays} day${leaveType.minimumNoticeDays === 1 ? "" : "s"}`,
            },
            {
              id: "carry",
              header: "Carried into next year",
              cell: (leaveType) =>
                leaveType.carryForwardAllowed
                  ? `${
                      leaveType.carryForwardLimit
                        ? `Up to ${leaveType.carryForwardLimit} days`
                        : "All unused"
                    }${
                      leaveType.carryForwardExpiryDays
                        ? `, use within ${leaveType.carryForwardExpiryDays} days`
                        : ""
                    }`
                  : "None (lost at year end)",
            },
            {
              id: "payout",
              header: "At contract end",
              cell: (leaveType) => (leaveType.payOutAtContractEnd ? "Unused leave paid out" : "Unused leave lost"),
            },
            {
              id: "pay",
              header: "Pay while on leave",
              cell: (leaveType) => (leaveType.isPaid ? leavePayStepsText(leaveType.paySteps) : "Unpaid"),
            },
            {
              id: "balances",
              header: "Employee balances",
              sortKey: "balances",
              defaultOrder: "desc",
              align: "end",
              cellClassName: "tabular-nums",
              cell: (leaveType) => leaveType.employeeBalanceCount,
            },
          ]}
        />
      </section>
    </SettingsSectionChrome>
  );
}
