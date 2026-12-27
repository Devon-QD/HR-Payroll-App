import Link from "next/link";
import { summariseLeaveDocumentRules } from "@/src/modules/hr/lib/leave-document-rules";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pencil, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { LeaveEntitlementRuleForm } from "@/src/modules/hr/components/leave-entitlement-rule-form";
import { RebuildLeaveBalancesButton } from "@/src/modules/hr/components/rebuild-leave-balances-button";
import { getLeaveTypeDetail } from "@/src/modules/hr/data/get-leave-types";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { LEAVE_TYPE_CATEGORY_OPTIONS } from "@/src/modules/hr/lib/infer-leave-type-category";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

function categoryLabel(category: string): string {
  return (
    LEAVE_TYPE_CATEGORY_OPTIONS.find((option) => option.value === category)
      ?.label ?? category
  );
}

export const metadata: Metadata = {
  title: "Leave type",
};

export const dynamic = "force-dynamic";

export default async function LeaveTypeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireLeaveManageAccess();

  const { id } = await params;
  const leaveType = await getLeaveTypeDetail(id);

  if (!leaveType) {
    notFound();
  }

  return (
    <SettingsSectionChrome
      code={leaveType.code}
      title={leaveType.name}
      section="Leave type"
      description={
        leaveType.description ??
        "Leave type configuration and entitlement rules."
      }
      status={
        <Badge variant={activeStateBadgeVariant(leaveType.isActive)}>
          {leaveType.isActive ? "Active" : "Inactive"}
        </Badge>
      }
      actions={
        <Button
          nativeButton={false}
          render={<Link href={`/people/leave/types/${leaveType.id}/edit`} />}
        >
          <Pencil />
          Edit
        </Button>
      }
    >
      <section className="grid gap-4 md:grid-cols-5">
        <div>
          <p className="text-xs text-muted-foreground">Code</p>
          <p className="mt-1 font-mono text-sm font-medium">{leaveType.code}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Category</p>
          <p className="mt-1 text-sm font-medium">
            {categoryLabel(leaveType.category)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Status</p>
          <div className="mt-1">
            <Badge variant={activeStateBadgeVariant(leaveType.isActive)}>
              {leaveType.isActive ? "Active" : "Inactive"}
            </Badge>
          </div>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Balance</p>
          <p className="mt-1 text-sm font-medium">
            {leaveType.balanceLink === "SHARED" ? `Uses ${leaveType.linkedLeaveTypeName}` : leaveType.requiresBalance ? "Uses a balance" : "No balance"}
          </p>
          {leaveType.balanceLink === "ALSO_FROM" ? <p className="mt-0.5 text-xs text-muted-foreground">Each day also comes off {leaveType.linkedLeaveTypeName}</p> : null}
          {leaveType.balanceLink === "WHEN_USED_UP" ? <p className="mt-0.5 text-xs text-muted-foreground">Then uses {leaveType.linkedLeaveTypeName}</p> : null}
          {leaveType.countsCalendarDays ? <p className="mt-0.5 text-xs text-muted-foreground">Counted in calendar days</p> : null}
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Documents</p>
          <p className="mt-1 text-sm font-medium">
            {leaveType.documentRules.length === 0
              ? "Not required"
              : summariseLeaveDocumentRules({ match: leaveType.documentRulesMatch, rules: leaveType.documentRules })}
          </p>
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3" data-testid="leave-type-events">
        <div>
          <h2 className="text-[0.9375rem] font-semibold text-heading">Events</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            For leave given when something happens, such as a death or a court summons: what counts, days for each, and how often.
          </p>
        </div>
        <Button nativeButton={false} variant="outline" render={<Link href={`/people/leave/types/${leaveType.id}/events`} />}>
          Open events
        </Button>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Entitlement rules
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <RebuildLeaveBalancesButton leaveTypeId={leaveType.id} />
            <Badge variant="secondary">
              {leaveType.entitlementRules.length} rule
              {leaveType.entitlementRules.length === 1 ? "" : "s"}
            </Badge>
          </div>
        </div>

        {leaveType.entitlementRules.length === 0 ? (
          <HubEmptyState message="No entitlement rules yet. Add one below." />
        ) : (
          <div className="divide-y divide-border/70">
            {leaveType.entitlementRules.map((rule) => (
              <article key={rule.id} className="grid gap-2 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{rule.name}</p>
                  <Badge variant={activeStateBadgeVariant(rule.isActive)}>
                    {rule.isActive ? "Active" : "Inactive"}
                  </Badge>
                  <Badge variant="outline">{rule.accrualMethod}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  {rule.annualEntitlement} days · priority {rule.priority}
                  {rule.employmentType
                    ? ` · ${rule.employmentType}`
                    : " · any employment type"}
                  {" ·"}
                  {rule.effectiveFrom}
                  {rule.effectiveTo ? ` to ${rule.effectiveTo}` : " onward"}
                </p>
                <div className="flex flex-wrap items-start gap-2">
                  <details className="group flex-1">
                    <summary className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-sm hover:bg-muted">
                      <Pencil className="size-3.5" />
                      Edit rule
                    </summary>
                    <div className="mt-3 rounded-lg border border-border p-3">
                      <LeaveEntitlementRuleForm leaveTypeId={leaveType.id} rule={rule} />
                    </div>
                  </details>
                  <RemoveRecordButton kind="leaveEntitlementRule" id={rule.id} name={rule.name} />
                </div>
              </article>
            ))}
          </div>
        )}

        <div>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-medium">
            <Plus className="size-4" />
            Add entitlement rule
          </h3>
          <LeaveEntitlementRuleForm leaveTypeId={leaveType.id} />
        </div>
      </section>
    </SettingsSectionChrome>
  );
}
