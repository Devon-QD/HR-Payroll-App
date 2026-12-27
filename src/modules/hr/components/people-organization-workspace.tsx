"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRightLeft, BriefcaseBusiness, Building2, ListTree, Network, Plus, Route, ShieldCheck, Table2, UserX, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { HubMetricGrid, HubMetricTile } from "@/src/components/layout/hub-ui";
import { PageShell } from "@/src/components/layout/page-shell";
import { AssignmentsTable } from "@/src/modules/governance/components/assignments-table";
import { ChangeSets } from "@/src/modules/governance/components/change-sets";
import { LineChangeDialog } from "@/src/modules/governance/components/line-change-dialog";
import { LineHistory } from "@/src/modules/governance/components/line-history";
import { OrganisationChart } from "@/src/modules/governance/components/organisation-chart";
import { PositionExtras } from "@/src/modules/governance/components/position-extras";
import { RouteCheck } from "@/src/modules/governance/components/route-check";
import { StructureWorkspace } from "@/src/modules/governance/components/structure-workspace";
import type { ChangeSetView, LineHistoryRow } from "@/src/modules/governance/data/change-sets";
import type { RouteCheckOptions } from "@/src/modules/governance/data/route-check";
import type { Workspace } from "@/src/modules/governance/data/workspace";
import type { LineDates } from "@/src/modules/governance/lib/assignments";
import { ApprovalPathDialog } from "@/src/modules/hr/components/approval-path-dialog";
import { AttachEmployeeToPositionDialog } from "@/src/modules/hr/components/attach-employee-to-position-dialog";
import { OrganizationAttentionList, organizationAttentionCount } from "@/src/modules/hr/components/organization-attention-list";
import { OrganizationPositionDetails } from "@/src/modules/hr/components/organization-position-details";
import { DepartmentStructureDialog, PositionStructureDialog } from "@/src/modules/hr/components/organization-structure-dialogs";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import type { OrganizationChartData } from "@/src/modules/hr/data/get-organization-chart";
import type { DepartmentRecord } from "@/src/modules/hr/data/get-people-structure";
import type { JobDescriptionFileView } from "@/src/modules/hr/data/get-position-job-description-files";
import type { LeaveRoutingPreview } from "@/src/modules/hr/lib/leave-routing-preview";
import { flattenOrganizationPositions } from "@/src/modules/hr/lib/organization-chart-view";
import { peopleWithoutBackup, type CoverDirectory, type OrganizationTab } from "@/src/modules/hr/lib/organization-cover";
import type { OrganizationHierarchyHealth } from "@/src/modules/hr/lib/organization-hierarchy-health";
import { isGovernanceChartGroup } from "@/src/modules/hr/lib/position-chart-group";

export type PeopleOrganizationWorkspaceProps = {
  /** People, positions and relationships, already cut to what this viewer may see. */
  workspace: Workspace;
  departments: DepartmentRecord[];
  chartData: OrganizationChartData;
  canManage: boolean;
  /** Sees relationships, signing and earlier dates. */
  seesGovernance: boolean;
  canEditRelationships: boolean;
  /** Leave runs on the published workflows. */
  governed: boolean;
  day: "past" | "today" | "future";
  /** Planned reporting changes. Empty for someone who may not change the structure. */
  changeSets: ChangeSetView[];
  /** Earlier lines of the position that is open. */
  lineHistory: { positionId: string | null; rows: LineHistoryRow[] };
  /** When each line began. Read only for the assignments tab. */
  lineDates: LineDates | null;
  /** What can be checked. Read only for the route check tab. */
  routeCheck: RouteCheckOptions | null;
  initial: { tab: OrganizationTab; view: string; focus: string | null; position: string | null; department: string | null; change: string | null; employee: string | null };
  hierarchyHealth: OrganizationHierarchyHealth;
  coverDirectory: CoverDirectory;
  leaveRoutingPreview: LeaveRoutingPreview | null;
  /** Current uploaded job description per position id. */
  jobDescriptions: Record<string, JobDescriptionFileView>;
};

const TABS: { value: OrganizationTab; label: string; icon: LucideIcon }[] = [
  { value: "chart", label: "Chart", icon: Network },
  { value: "structure", label: "Departments and positions", icon: ListTree },
  { value: "assignments", label: "Assignments", icon: Table2 },
  { value: "route", label: "Route check", icon: Route },
  { value: "changes", label: "Changes", icon: ArrowRightLeft },
  { value: "attention", label: "Needs attention", icon: AlertTriangle },
];

type PositionForm = { departmentId?: string; positionId?: string };

/** The one page for the structure: the chart, the departments and positions, and what needs fixing. */
export function PeopleOrganizationWorkspace({ workspace: w, departments, chartData, canManage, seesGovernance, canEditRelationships, governed, day, changeSets, lineHistory, lineDates, routeCheck, initial, hierarchyHealth, coverDirectory, leaveRoutingPreview, jobDescriptions }: PeopleOrganizationWorkspaceProps) {
  const router = useRouter();
  const positions = useMemo(() => flattenOrganizationPositions(chartData), [chartData]);
  const [tab, setTab] = useState<OrganizationTab>(initial.tab);
  const [view, setView] = useState(initial.view);
  const [department, setDepartment] = useState(initial.department ?? positions.get(initial.position ?? "")?.departmentId ?? null);
  const [openId, setOpenId] = useState(initial.position && positions.has(initial.position) ? initial.position : null);
  const [pathTarget, setPathTarget] = useState<{ positionId: string; assignmentId: string } | null>(null);
  const [assignId, setAssignId] = useState<string | null>(null);
  const [departmentForm, setDepartmentForm] = useState<{ id: string | null } | null>(null);
  const [positionForm, setPositionForm] = useState<PositionForm | null>(null);
  const [routeFor, setRouteFor] = useState(initial.employee);
  const [line, setLine] = useState<{ positionId: string; managerId: string | null } | null>(null);

  /** Keeps the chart's own choices (view, date) in the address. */
  function address(values: Record<string, string | null>) {
    const params = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(values)) if (value) params.set(key, value); else params.delete(key);
    router.replace(`/people/structure${params.size ? `?${params}` : ""}`, { scroll: false });
  }
  function chooseTab(next: OrganizationTab) {
    setTab(next);
    // Only the chart shows another day; everything else works on today's structure.
    address({ tab: next === "chart" ? null : next, focus: null, change: null, employee: null, ...(next === "chart" ? {} : { asOf: null }) });
  }
  function openChange(id: string) {
    setTab("changes");
    address({ tab: "changes", change: id });
  }
  function checkRoute(employeeId: string) {
    setRouteFor(employeeId);
    setTab("route");
    address({ tab: "route", employee: employeeId });
  }
  function openPosition(id: string) {
    // A Board seat, or one in a department not in use, has only its own page.
    if (!positions.has(id)) { router.push(`/people/structure/positions/${id}`); return; }
    setOpenId(id);
    // Its department stays unfolded on the positions tab.
    setDepartment(positions.get(id)!.departmentId);
    address({ position: id });
  }
  function closePosition() {
    setOpenId(null);
    address({ position: null });
  }
  function openPath(employeeId: string) {
    for (const position of positions.values()) {
      const holder = position.holders.find((h) => h.employeeId === employeeId);
      if (holder) { setPathTarget({ positionId: position.id, assignmentId: holder.assignmentId }); return; }
    }
    router.push(`/people/employees/${employeeId}`);
  }

  const open = openId ? positions.get(openId) : undefined;
  const record = (id: string | null | undefined) => departments.flatMap((d) => d.positions.map((p) => ({ ...p, departmentId: d.id, departmentName: d.name }))).find((p) => p.id === id);
  const editing = record(positionForm?.positionId);
  const assigning = record(assignId);
  const pathPosition = pathTarget ? positions.get(pathTarget.positionId) : undefined;
  const pathHolder = pathPosition?.holders.find((h) => h.assignmentId === pathTarget?.assignmentId);
  const moving = line ? w.positions.find((p) => p.id === line.positionId) : undefined;
  const myDrafts = changeSets.filter((c) => c.mine && c.status === "DRAFT");
  const drafts = myDrafts.map((c) => ({ id: c.id, title: c.title }));
  const openChanges = changeSets.filter((c) => c.status === "DRAFT" || c.status === "SUBMITTED" || c.status === "SCHEDULED").length;

  const withoutCover = useMemo(() => peopleWithoutBackup(positions, coverDirectory), [positions, coverDirectory]);
  // Board seats sit outside the reporting structure: not "needs attention".
  const health = useMemo<OrganizationHierarchyHealth>(() => {
    const issues = hierarchyHealth.issues.filter((issue) => {
      const position = positions.get(issue.positionId);
      return !position || !(isGovernanceChartGroup(position.chartGroup) || position.isChartUnit);
    });
    return { ...hierarchyHealth, issues, issueCount: issues.length };
  }, [hierarchyHealth, positions]);
  const gaps = useMemo(() => {
    const of = (...kinds: string[]) => new Set(health.issues.filter((i) => kinds.includes(i.kind)).map((i) => i.positionId));
    return { missing: of("MISSING_REPORTS_TO", "BROKEN_REPORTS_TO"), emptyAbove: of("VACANT_SUPERVISOR") };
  }, [health]);
  // The list already shows missing managers and managers not in use.
  const problems = w.problems.filter((p) => p.kind !== "NO_LINE" && p.kind !== "NOT_IN_USE");
  const attentionCount = organizationAttentionCount(health) + problems.length;
  // Counted from the list it opens. Board seats are not vacancies.
  const vacant = health.issues.filter((issue) => issue.kind === "VACANT_POSITION").length;
  const noManager = health.issues.filter((issue) => issue.kind === "MISSING_REPORTS_TO" || issue.kind === "BROKEN_REPORTS_TO").length;

  const tile = (label: string, value: number, icon: LucideIcon, target: OrganizationTab, more: { emphasize?: boolean; hint?: string } = {}) => (
    <button
      type="button"
      onClick={() => chooseTab(target)}
      className="rounded-xl text-left transition-transform hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      aria-label={`${label}: ${value}. Show ${TABS.find((t) => t.value === target)?.label}`}
    >
      <HubMetricTile label={label} value={value} icon={icon} {...more} />
    </button>
  );

  return (
    <PageShell size="xl">
      <PeoplePageHeader
        title="Organisation"
        description="Who reports to whom, the departments and positions, and what needs fixing."
        actions={canManage ? (
          <>
            <Button type="button" variant="outline" disabled={!departments.length} onClick={() => setPositionForm({})}><Plus />New position</Button>
            <Button type="button" onClick={() => setDepartmentForm({ id: null })}><Plus />New department</Button>
          </>
        ) : undefined}
      />

      <div role="tablist" aria-label="Organisation views" className="inline-flex max-w-full flex-wrap gap-1 self-start rounded-lg border border-border/70 bg-muted/30 p-1">
        {TABS.filter((t) => (t.value !== "changes" || canManage) && (t.value !== "route" || seesGovernance)).map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            data-testid={`org-tab-${value}`}
            onClick={() => chooseTab(value)}
            className={cn("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors", tab === value ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:bg-background/70 hover:text-foreground")}
          >
            <Icon className="size-3.5 shrink-0 opacity-70" />
            {label}
            {value === "changes" && openChanges ? <span className="rounded-full bg-tint px-1.5 text-xs text-primary tabular-nums">{openChanges}</span> : null}
            {value === "attention" && attentionCount ? <span className="rounded-full bg-warning/15 px-1.5 text-xs text-warning-ink tabular-nums">{attentionCount}</span> : null}
          </button>
        ))}
      </div>

      {tab === "chart" ? (
        <div role="tabpanel" aria-label="Chart">
          <OrganisationChart
            key={w.asOf}
            workspace={w}
            canEditStructure={canManage}
            canEditRelationships={canEditRelationships}
            seesGovernance={seesGovernance}
            initialView={view}
            focus={initial.focus}
            day={day}
            drafts={drafts}
            openPosition={openPosition}
            openPath={openPath}
            viewChanged={setView}
          />
        </div>
      ) : tab === "changes" ? (
        <div role="tabpanel" aria-label="Changes">
          <ChangeSets workspace={w} sets={changeSets} focus={initial.change} />
        </div>
      ) : tab === "assignments" ? (
        <div role="tabpanel" aria-label="Assignments">
          <AssignmentsTable workspace={w} dates={lineDates} gaps={gaps} drafts={myDrafts} canEdit={canManage} seesGovernance={seesGovernance} openPosition={openPosition} openChange={openChange} checkRoute={checkRoute} />
        </div>
      ) : tab === "route" ? (
        <div role="tabpanel" aria-label="Route check">
          {routeCheck ? <RouteCheck key={routeFor} workspace={w} options={routeCheck} employee={routeFor} inUse={governed} /> : <Skeleton className="h-64 w-full" />}
        </div>
      ) : (
        <HubMetricGrid columns={5}>
          {tile("Departments", chartData.totals.departments, Building2, "structure")}
          {tile("Positions", chartData.totals.positions, BriefcaseBusiness, "structure", { hint: `${w.people.length} people` })}
          {tile("Vacant", vacant, UserX, "attention", { emphasize: true })}
          {tile("No manager set", noManager, AlertTriangle, "attention", { emphasize: true })}
          {tile("No backup approver", withoutCover.length, ShieldCheck, "attention")}
        </HubMetricGrid>
      )}

      {tab === "structure" ? (
        <div role="tabpanel" aria-label="Departments and positions">
          <StructureWorkspace
            workspace={w}
            canEdit={canManage}
            focus={department}
            openPosition={openPosition}
            editDepartment={(id) => setDepartmentForm({ id })}
            newPosition={(departmentId) => setPositionForm({ departmentId })}
          />
        </div>
      ) : null}

      {tab === "attention" ? (
        <div role="tabpanel" aria-label="Needs attention">
          <OrganizationAttentionList health={health} problems={problems} withoutCover={withoutCover} canManage={canManage} onOpenPosition={openPosition} onAssign={setAssignId} onOpenPath={setPathTarget} />
        </div>
      ) : null}

      <Drawer open={open != null && line == null} onOpenChange={(next) => { if (!next) closePosition(); }} width="lg" title={open?.title ?? "Position"} description={open?.departmentName}>
        {open ? (
          <OrganizationPositionDetails
            position={open}
            positions={positions}
            directory={coverDirectory}
            canManage={canManage}
            governed={governed}
            leaveRoutingPreview={leaveRoutingPreview}
            jobDescription={jobDescriptions[open.id] ?? null}
            extras={<><PositionExtras key={open.id} workspace={w} positionId={open.id} canEdit={canManage && day === "today"} /><LineHistory rows={lineHistory.positionId === open.id ? lineHistory.rows : null} planned={w.planned.filter((p) => p.positionIds.includes(open.id))} canManage={canManage} /></>}
            onReviewLine={(managerId) => { setLine({ positionId: open.id, managerId }); }}
            onAssign={() => { setAssignId(open.id); closePosition(); }}
            onEditPosition={() => setPositionForm({ positionId: open.id })}
            onDeleted={closePosition}
            onSelectPosition={openPosition}
            onOpenPath={(assignmentId) => setPathTarget({ positionId: open.id, assignmentId })}
          />
        ) : null}
      </Drawer>

      {line && moving ? <LineChangeDialog workspace={w} positionId={moving.id} managerId={line.managerId} drafts={drafts} onClose={() => setLine(null)} onDone={() => setLine(null)} /> : null}

      {pathPosition && pathHolder ? (
        <ApprovalPathDialog key={pathHolder.assignmentId} open onOpenChange={(next) => { if (!next) setPathTarget(null); }} position={pathPosition} holder={pathHolder} positions={positions} directory={coverDirectory} canManage={canManage} governed={governed} />
      ) : null}

      {canManage ? (
        <>
          <DepartmentStructureDialog
            open={departmentForm != null}
            onOpenChange={(next) => { if (!next) setDepartmentForm(null); }}
            department={departments.find((d) => d.id === departmentForm?.id) ?? null}
            onSuccess={(id) => { if (id) { setDepartment(id); setTab("structure"); address({ tab: "structure", department: id }); } router.refresh(); }}
          />
          <PositionStructureDialog
            open={positionForm != null}
            onOpenChange={(next) => { if (!next) setPositionForm(null); }}
            departments={departments}
            defaultDepartmentId={positionForm?.departmentId}
            position={editing ?? null}
            onSuccess={(id, created) => { if (created?.departmentId) setDepartment(created.departmentId); if (id) { setOpenId(id); address({ position: id }); } router.refresh(); }}
          />
          {assigning ? (
            <AttachEmployeeToPositionDialog open onOpenChange={(next) => { if (!next) setAssignId(null); }} positionId={assigning.id} positionTitle={assigning.title} departmentName={assigning.departmentName} onSuccess={() => router.refresh()} />
          ) : null}
        </>
      ) : null}
    </PageShell>
  );
}
