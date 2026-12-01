import type { Metadata } from "next";
import { GitBranch, Repeat, ShieldCheck, UserCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { prisma } from "@/lib/prisma";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { PageSection } from "@/src/components/layout/page-section";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate } from "@/src/lib/format";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { hrManagedEmployeeWhere } from "@/src/modules/hr/lib/hr-managed-workforce";
import {
  AddDelegationDrawer,
  AddOverrideDrawer,
  EngineSettingsForm,
  RevokeButton,
} from "@/src/modules/workflow/components/routing-controls";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";

export const metadata: Metadata = {
  title: "Leave approval routing",
};

export const dynamic = "force-dynamic";

function period(from: Date, to: Date | null): string {
  return to ? `${formatDisplayDate(from.toISOString())} – ${formatDisplayDate(to.toISOString())}` : `From ${formatDisplayDate(from.toISOString())}`;
}

export default async function LeaveRoutingPage() {
  await requireLeaveManageAccess();
  const user = await requireCurrentUser();
  const organizationId = user.organizationId;

  const [settings, delegations, overrides, users, employees, instances] = await Promise.all([
    getWorkflowEngineSettings(organizationId),
    prisma.workflowDelegation.findMany({
      where: { organizationId, revokedAt: null },
      orderBy: { startsOn: "desc" },
    }),
    prisma.workflowApproverOverride.findMany({
      where: { organizationId, revokedAt: null },
      orderBy: { effectiveFrom: "desc" },
    }),
    prisma.user.findMany({
      where: { organizationId, isActive: true, OR: [{ employee: null }, { employee: hrManagedEmployeeWhere }] },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.employee.findMany({
      where: { organizationId, isArchived: false, ...hrManagedEmployeeWhere },
      select: { id: true, firstName: true, lastName: true, employeeNumber: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.workflowInstance.groupBy({
      by: ["mode", "agreesWithLegacy"],
      where: { organizationId, workflowKey: "leave" },
      _count: { _all: true },
    }),
  ]);

  const people = users.map((u) => ({ id: u.id, label: `${u.firstName} ${u.lastName}` }));
  const employeeOptions = employees.map((e) => ({ id: e.id, label: `${e.firstName} ${e.lastName} · ${e.employeeNumber}` }));
  const nameOf = (id: string) => people.find((p) => p.id === id)?.label ?? "Unknown user";
  const employeeOf = (id: string) => employeeOptions.find((p) => p.id === id)?.label ?? "Unknown employee";
  const count = (agrees: boolean | null) =>
    instances.filter((i) => i.agreesWithLegacy === agrees).reduce((sum, i) => sum + i._count._all, 0);
  const agreeing = count(true);
  const differing = count(false);

  return (
    <SettingsSectionChrome
      title="Approval routing"
      description="The workflow engine behind leave approvals: who routes new requests, reminders and escalation, delegations and person-level overrides."
    >
      <PageSection aria-labelledby="engine-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading id="engine-heading" icon={GitBranch}>
            Workflow engine
          </SectionHeading>
          <Badge variant={settings.leaveMode === "AUTHORITATIVE" ? "success" : "secondary"}>
            {settings.leaveMode === "AUTHORITATIVE" ? "Engine routes leave" : "Shadow"}
          </Badge>
        </div>
        <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p>
            Since it was installed the engine has worked out a route for{" "}
            <strong>{agreeing + differing}</strong> leave request{agreeing + differing === 1 ? "" : "s"}:{" "}
            <strong>{agreeing}</strong> matched the current routing and <strong>{differing}</strong> differed. Routing order:
            person override → reporting line → department head → HR. Board members are never routed.
          </p>
        </div>
        <EngineSettingsForm settings={settings} canEdit />
      </PageSection>

      <PageSection aria-labelledby="delegations-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading id="delegations-heading" icon={Repeat}>
            Delegations and alternates
          </SectionHeading>
          <AddDelegationDrawer people={people} canChooseFrom currentUserId={user.id} />
        </div>
        <p className="text-xs text-muted-foreground">Used when the engine routes leave (not in shadow).</p>
        <DataTable
          caption="Active delegations and alternates"
          rows={delegations}
          getRowId={(d) => d.id}
          empty={<EmptyState title="No delegations" description="Approvers can also delegate their own approvals from the approvals queue." />}
          columns={[
            { id: "from", header: "Approver", card: "title", cell: (d) => nameOf(d.fromUserId) },
            { id: "to", header: "Goes to", cell: (d) => nameOf(d.toUserId) },
            {
              id: "kind",
              header: "Type",
              cell: (d) => <Badge variant="outline">{d.kind === "ALTERNATE" ? "Alternate (while away)" : "Delegation"}</Badge>,
            },
            { id: "when", header: "When", nowrap: true, cell: (d) => period(d.startsOn, d.endsOn) },
            { id: "reason", header: "Reason", hideBelow: "lg", cell: (d) => d.reason ?? "—" },
            {
              id: "end",
              header: "",
              interactive: true,
              align: "end",
              cell: (d) => (
                <RevokeButton id={d.id} kind="delegation" label={`${nameOf(d.fromUserId)} → ${nameOf(d.toUserId)}`} />
              ),
            },
          ]}
        />
      </PageSection>

      <PageSection aria-labelledby="overrides-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading id="overrides-heading" icon={UserCheck}>
            Person approver overrides
          </SectionHeading>
          <AddOverrideDrawer employees={employeeOptions} people={people} />
        </div>
        <p className="text-xs text-muted-foreground">
          Reporting lines follow positions, but not only: a named person can approve one employee&apos;s leave instead.
        </p>
        <DataTable
          caption="Active person approver overrides"
          rows={overrides}
          getRowId={(o) => o.id}
          empty={<EmptyState title="No overrides" description="Everyone's leave follows the position reporting line." />}
          columns={[
            { id: "employee", header: "Employee", card: "title", cell: (o) => employeeOf(o.subjectEmployeeId) },
            { id: "approver", header: "Approved by", cell: (o) => nameOf(o.approverUserId) },
            { id: "when", header: "When", nowrap: true, cell: (o) => period(o.effectiveFrom, o.effectiveTo) },
            { id: "reason", header: "Reason", hideBelow: "lg", cell: (o) => o.reason },
            {
              id: "end",
              header: "",
              interactive: true,
              align: "end",
              cell: (o) => (
                <RevokeButton
                  id={o.id}
                  kind="override"
                  label={`${employeeOf(o.subjectEmployeeId)} → ${nameOf(o.approverUserId)}`}
                />
              ),
            },
          ]}
        />
      </PageSection>
    </SettingsSectionChrome>
  );
}
