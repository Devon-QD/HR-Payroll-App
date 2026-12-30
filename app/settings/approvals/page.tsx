import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { prisma } from "@/lib/prisma";
import { NotFoundState } from "@/src/components/app/states/states";
import { CalmCard } from "@/src/components/record/detail";
import { APPROVALS_VIEW } from "@/src/config/settings-nav.config";
import { openAppraisals } from "@/src/modules/appraisals/services/appraisal-activation";
import { ApprovalPoliciesWorkspace } from "@/src/modules/approvals/components/approval-policies-workspace";
import { getApprovalPolicies } from "@/src/modules/approvals/data/get-approval-policies";
import { summarise } from "@/src/modules/approvals/lib/policy-model";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ActivationPanel } from "@/src/modules/governance/components/activation-panel";
import { approvalTab, ApprovalsFrame } from "@/src/modules/governance/components/approvals-frame";
import { ExceptionsList } from "@/src/modules/governance/components/exceptions-list";
import { NoticeSettingsForm } from "@/src/modules/governance/components/notice-settings-form";
import { PolicyCards } from "@/src/modules/governance/components/policy-cards";
import { PolicyForm } from "@/src/modules/governance/components/policy-form";
import { RelationshipMatrix } from "@/src/modules/governance/components/relationship-matrix";
import { RouteCheck } from "@/src/modules/governance/components/route-check";
import { getGovernanceViewer, type GovernanceViewer } from "@/src/modules/governance/data/access";
import { listRules } from "@/src/modules/governance/data/authority-view";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { loadRouteCheckOptions } from "@/src/modules/governance/data/route-check";
import { loadWorkspace } from "@/src/modules/governance/data/workspace";
import { APPRAISAL_KIND_CODES } from "@/src/modules/governance/lib/contexts";
import { openRequests } from "@/src/modules/governance/services/activation";
import { getNoticeSettings } from "@/src/modules/governance/services/notices";
import { listPolicyExceptions, loadPolicyCards, peopleAtTop } from "@/src/modules/governance/services/policies";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { EngineSettingsForm } from "@/src/modules/workflow/components/routing-controls";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";

export const metadata: Metadata = { title: "Approvals" };
export const dynamic = "force-dynamic";

const one = (v: unknown) => (typeof v === "string" && v ? v : null);
/** Shown as policies above, so not again in the list of other sign-offs. */
const AS_POLICIES = new Set(["leave:sick", "leave:vacation", "leave:personal", "leave:other", "expense:claim", "registry:requisition", "people:appraisal"]);

/** Settings → Approvals: the one place that says who approves what. */
export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ tab?: string; employee?: string }> }) {
  const [params, capabilities, viewer] = await Promise.all([searchParams, requireAuthenticatedCapabilities(), getGovernanceViewer()]);
  if (!capabilities.canAny(...APPROVALS_VIEW)) return <NotFoundState description="Approvals need administration, people management or governance access." />;
  const tab = viewer.canView ? approvalTab(params.tab) : "policies";
  return (
    <ApprovalsFrame tab={tab} full={viewer.canView}>
      {tab === "policies" ? <Policies viewer={viewer} />
        : tab === "people" ? <People viewer={viewer} employee={one(params.employee)} />
        : tab === "exceptions" ? <Exceptions viewer={viewer} employee={one(params.employee)} />
        : tab === "away" ? <Away viewer={viewer} />
        : <Advanced viewer={viewer} />}
    </ApprovalsFrame>
  );
}

async function Policies({ viewer }: { viewer: GovernanceViewer }) {
  const organizationId = await requireSessionOrganizationId();
  const [cards, live, others] = await Promise.all([loadPolicyCards(organizationId), isGovernanceLive(organizationId), getApprovalPolicies()]);
  const policies = others?.policies.filter((p) => !AS_POLICIES.has(p.key)) ?? [];
  const findings = others?.findings.filter((f) => !f.policyKey || !AS_POLICIES.has(f.policyKey)) ?? [];
  return (
    <>
      {live ? null : <p className="rounded-xl border border-info/40 bg-info-bg p-3 text-sm">New leave still goes the earlier way. {viewer.canPublish ? <><Link href="/settings/approvals?tab=advanced" className="font-medium underline underline-offset-2">Switch leave to these policies</Link> when you are ready.</> : "An administrator can switch it to these policies."}</p>}
      <PolicyCards cards={cards} canEdit={viewer.canPublish} />
      {policies.length ? (
        <section className="space-y-3" aria-labelledby="other-sign-offs">
          <div><h2 id="other-sign-offs" className="text-base font-semibold text-heading">Pay, contracts and other sign-offs</h2><p className="text-sm text-muted-foreground">These go to an office or to people with a permission, not to a person&apos;s own supervisor.</p></div>
          <ApprovalPoliciesWorkspace policies={policies} findings={findings} summary={summarise(policies, findings)} />
        </section>
      ) : null}
    </>
  );
}

async function People({ viewer, employee }: { viewer: GovernanceViewer; employee: string | null }) {
  const workspace = await loadWorkspace(viewer.organizationId);
  const [options, live] = await Promise.all([loadRouteCheckOptions(viewer.organizationId, [...workspace.contexts, ...workspace.moreContexts]), isGovernanceLive(viewer.organizationId)]);
  return <RouteCheck key={employee} workspace={workspace} options={options} employee={employee} inUse={live} />;
}

async function Exceptions({ viewer, employee }: { viewer: GovernanceViewer; employee: string | null }) {
  const [rows, workspace, rules] = await Promise.all([listPolicyExceptions(viewer.organizationId), loadWorkspace(viewer.organizationId), listRules(viewer.organizationId, "RELATIONSHIP")]);
  return (
    <>
      <ExceptionsList rows={rows} canManage={viewer.canManage} canPublish={viewer.canPublish} />
      <section className="space-y-3" aria-labelledby="set-exception">
        <div>
          <h2 id="set-exception" className="text-base font-semibold text-heading">Who each person answers to</h2>
          <p className="text-sm text-muted-foreground">It comes from the <Link href="/people/structure" className="text-primary underline-offset-2 hover:underline">organisation chart</Link>, so change the chart when someone&apos;s supervisor changes. Choose a box here only when one kind of request must go to someone else.</p>
        </div>
        <RelationshipMatrix workspace={workspace} rules={rules} canEdit={viewer.canManage} employee={employee} />
      </section>
    </>
  );
}

async function Away({ viewer }: { viewer: GovernanceViewer }) {
  const [org, notices] = await Promise.all([loadOrgSnapshot(viewer.organizationId), getNoticeSettings(viewer.organizationId)]);
  const people = [...org.users.values()].filter((u) => u.isActive && u.employeeId && org.employees.get(u.employeeId)?.isBoard === false).map((u) => ({ id: u.id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <PolicyForm policy={org.policy} canEdit={viewer.canManage} people={people} atTop={peopleAtTop(org)} />
      <NoticeSettingsForm settings={notices} canEdit={viewer.canManage} />
    </>
  );
}

const TOOLS = [
  { href: "/governance/studio", label: "Workflow Studio", about: "Routes with conditions, committees or branches, such as leave over ten days going one step further." },
  { href: "/governance/authority", label: "Signing authority", about: "Who may sign, up to which limit, and who signs while an officer is away." },
];

async function Advanced({ viewer }: { viewer: GovernanceViewer }) {
  const { organizationId } = viewer, named = { organizationId, kind: "WORKFLOW", endedAt: null };
  const [settings, live, open, prepared, appraisals, appraisalRules] = await Promise.all([
    getWorkflowEngineSettings(organizationId), isGovernanceLive(organizationId), openRequests(organizationId),
    prisma.governanceRule.count({ where: { ...named, contextCode: { startsWith: "leave" } } }),
    openAppraisals(organizationId),
    prisma.governanceRule.count({ where: { ...named, contextCode: { in: [...APPRAISAL_KIND_CODES] } } }),
  ]);
  return (
    <>
      <CalmCard title="Tools">
        <ul className="divide-y divide-border">
          {TOOLS.map((t) => <li key={t.href}><Link href={t.href} className="flex items-center gap-3 py-3 outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/40"><span className="min-w-0 flex-1"><span className="block font-medium">{t.label}</span><span className="block text-sm text-muted-foreground">{t.about}</span></span><ChevronRight aria-hidden className="size-4 text-muted-foreground" /></Link></li>)}
          {live ? null : <li><Link href="/people/leave/workflow" className="flex items-center gap-3 py-3 outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/40"><span className="min-w-0 flex-1"><span className="block font-medium">Earlier leave settings</span><span className="block text-sm text-muted-foreground">In use until leave is switched to the policies.</span></span><ChevronRight aria-hidden className="size-4 text-muted-foreground" /></Link></li>}
        </ul>
      </CalmCard>
      {viewer.canPublish ? <ActivationPanel live={live} prepared={prepared > 0} open={open} /> : null}
      {viewer.canPublish ? <ActivationPanel about="appraisals" live={settings.appraisalMode === "GOVERNANCE"} prepared={appraisalRules > 0} open={appraisals} /> : null}
      {live && open.earlier ? <CalmCard title="Leave requests from before the switch"><EngineSettingsForm settings={settings} canEdit={viewer.canManage} /></CalmCard> : null}
    </>
  );
}
