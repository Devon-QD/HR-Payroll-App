import type { Metadata } from "next";
import Link from "next/link";
import { GitBranch, Repeat, ShieldCheck, UserCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { prisma } from "@/lib/prisma";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { PageSection } from "@/src/components/layout/page-section";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { EngineSettingsForm, RevokeButton } from "@/src/modules/workflow/components/routing-controls";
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

  const [settings, delegations, overrides, users, employees, instances, backups] = await Promise.all([
    getWorkflowEngineSettings(organizationId),
    prisma.workflowDelegation.findMany({
      where: {
        organizationId,
        revokedAt: null,
        reference: null,
        OR: [{ endsOn: null }, { endsOn: { gte: new Date(`${todayIsoDate()}T00:00:00.000Z`) } }],
      },
      orderBy: { startsOn: "desc" },
    }),
    prisma.workflowApproverOverride.findMany({
      where: { organizationId, revokedAt: null },
      orderBy: { effectiveFrom: "desc" },
    }),
    prisma.user.findMany({
      where: { organizationId, isActive: true, OR: [{ employee: null }, { employee: staffOnlyEmployeeWhere() }] },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.employee.findMany({
      where: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
      select: { id: true, firstName: true, lastName: true, employeeNumber: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.workflowInstance.groupBy({
      by: ["mode", "agreesWithLegacy"],
      where: { organizationId, workflowKey: "leave" },
      _count: { _all: true },
    }),
    prisma.workflowBackupApprover.findMany({
      where: { organizationId, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, subjectEmployeeId: true, backupUserId: true },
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
      title="Reminders & escalation"
      description="The workflow engine behind leave approvals: who routes new requests, reminders and escalation."
    >
      {settings.leaveMode === "GOVERNANCE" ? (
        <p className="rounded-xl border border-info/40 bg-info-bg p-3 text-sm">
          New leave follows the published workflows, with their own reminders. Set who approves for one person in{" "}
          <Link href="/governance/relationships" className="font-medium underline underline-offset-2">
            Who approves for whom
          </Link>
          . What is on this page only applies to requests that started earlier.
        </p>
      ) : null}
      <PageSection aria-labelledby="engine-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading id="engine-heading" icon={GitBranch}>
            Workflow engine
          </SectionHeading>
          <Badge variant={settings.leaveMode === "SHADOW" ? "secondary" : "success"}>
            {settings.leaveMode === "GOVERNANCE" ? "Governance workflows" : settings.leaveMode === "AUTHORITATIVE" ? "Engine routes leave" : "Shadow"}
          </Badge>
        </div>
        <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p>
            Since it was installed the engine has worked out a route for{" "}
            <strong>{agreeing + differing}</strong> leave request{agreeing + differing === 1 ? "" : "s"}:{" "}
            <strong>{agreeing}</strong> matched the current routing and <strong>{differing}</strong> differed. Routing order:
            approver (reporting line) → their backup while the approver is away → next person up → HR. Board members are never routed.
          </p>
        </div>
        <EngineSettingsForm settings={settings} canEdit />
      </PageSection>

      <PageSection aria-labelledby="delegations-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading id="delegations-heading" icon={Repeat}>
            Backup approvers
          </SectionHeading>
          <Link
            href="/people/structure?tab=attention"
            className="text-sm font-medium text-primary underline-offset-2 hover:underline"
          >
            Change on the Organization page
          </Link>
        </div>
        <p className="text-xs text-muted-foreground">
          Each person&apos;s approval path is set on the Organization page (click the person). Shown here for reference.
        </p>
        <DataTable
          caption="Backup approvers"
          rows={backups}
          getRowId={(b) => b.id}
          empty={<EmptyState title="None set" description="While someone's approver is away, their leave goes to the next person up." />}
          columns={[
            { id: "employee", header: "Employee", card: "title", cell: (b) => employeeOf(b.subjectEmployeeId) },
            { id: "backup", header: "If their approver is away", cell: (b) => nameOf(b.backupUserId) },
          ]}
        />
        {delegations.length ? (
          <DataTable
            caption="Older delegations and alternates"
            rows={delegations}
            getRowId={(d) => d.id}
            columns={[
              { id: "from", header: "Approver", card: "title", cell: (d) => nameOf(d.fromUserId) },
              { id: "to", header: "Goes to", cell: (d) => nameOf(d.toUserId) },
              {
                id: "kind",
                header: "When",
                cell: (d) => (
                  <Badge variant="outline">{d.kind === "ALTERNATE" ? "While away" : period(d.startsOn, d.endsOn)}</Badge>
                ),
              },
            ]}
          />
        ) : null}
      </PageSection>

      {overrides.length ? (
      <PageSection aria-labelledby="overrides-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading id="overrides-heading" icon={UserCheck}>
            Person approver overrides
          </SectionHeading>
        </div>
        <p className="text-xs text-muted-foreground">
          Older settings where a named person approves one employee&apos;s leave. New ones are not added: set the
          person&apos;s own reporting line on the Organization page instead. End these when no longer needed.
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
                <RevokeButton id={o.id} label={`${employeeOf(o.subjectEmployeeId)} → ${nameOf(o.approverUserId)}`} />
              ),
            },
          ]}
        />
      </PageSection>
      ) : null}
    </SettingsSectionChrome>
  );
}
