import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, FileCheck2, Plus, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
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

export default async function LeaveTypesPage() {
  await requireLeaveManageAccess();

  const leaveTypes = await getLeaveTypes();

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
          <h2 className="text-sm font-semibold tracking-wide uppercase">
            Configured leave
          </h2>
        </div>

        {leaveTypes.length === 0 ? (
          <HubEmptyState message="No leave types have been configured." />
        ) : (
          <div className="divide-y divide-border/70">
            {leaveTypes.map((leaveType) => (
              <Link
                key={leaveType.id}
                href={`/people/leave/types/${leaveType.id}`}
                className="grid gap-6 py-6 hover:bg-muted/20 lg:grid-cols-[1fr_10rem_10rem_10rem]"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{leaveType.name}</p>

                    <Badge variant="outline">{leaveType.code}</Badge>

                    <Badge variant="outline">
                      {categoryLabel(leaveType.category)}
                    </Badge>

                    <Badge
                      variant={activeStateBadgeVariant(leaveType.isActive)}
                    >
                      {leaveType.isActive ? "Active" : "Inactive"}
                    </Badge>

                    <Badge variant="secondary">
                      {leaveType.isPaid ? "Paid" : "Unpaid"}
                    </Badge>
                  </div>

                  <p className="mt-2 text-sm text-muted-foreground">
                    {leaveType.description ?? "No description provided."}
                  </p>

                  <div className="mt-4 flex flex-wrap gap-4 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="size-4" />
                      {leaveType.entitlementRuleCount}
                      {" "}
                      entitlement rule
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
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">Notice</p>
                  <p className="mt-1 text-sm font-medium">
                    {leaveType.minimumNoticeDays} day
                    {leaveType.minimumNoticeDays === 1 ? "" : "s"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">Carry forward</p>
                  <p className="mt-1 text-sm font-medium">
                    {leaveType.carryForwardAllowed
                      ? leaveType.carryForwardLimit
                        ? `Up to ${leaveType.carryForwardLimit}`
                        : "Allowed"
                      : "Not allowed"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">
                    Employee balances
                  </p>
                  <p className="mt-1 text-sm font-medium">
                    {leaveType.employeeBalanceCount}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </SettingsSectionChrome>
  );
}
