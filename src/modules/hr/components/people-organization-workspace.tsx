"use client";

import type { JobDescriptionFileView } from "@/src/modules/hr/data/get-position-job-description-files";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import {
  AlertTriangle,
  BriefcaseBusiness,
  Building2,
  ListTree,
  Network,
  Pencil,
  Plus,
  Printer,
  ShieldCheck,
  UserX,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { HubMetricGrid, HubMetricTile } from "@/src/components/layout/hub-ui";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu, type OverflowMenuItem } from "@/src/components/overflow-menu";
import {
  updateAssignmentReporting,
  type AssignmentReportingFormState,
} from "@/src/modules/hr/actions/update-assignment-reporting";
import {
  updatePositionReporting,
  type PositionReportingFormState,
} from "@/src/modules/hr/actions/update-position-reporting";
import { AttachEmployeeToPositionDialog } from "@/src/modules/hr/components/attach-employee-to-position-dialog";
import { DeleteDepartmentButton } from "@/src/modules/hr/components/delete-department-button";
import {
  OrganizationAttentionList,
  organizationAttentionCount,
} from "@/src/modules/hr/components/organization-attention-list";
import {
  OrganizationChartFullscreen,
  OrganizationChartFullscreenTrigger,
} from "@/src/modules/hr/components/organization-chart-fullscreen";
import { ApprovalPathDialog } from "@/src/modules/hr/components/approval-path-dialog";
import { OrganizationPeopleChart } from "@/src/modules/hr/components/organization-people-chart";
import { OrganizationPositionDetails } from "@/src/modules/hr/components/organization-position-details";
import {
  DepartmentStructureDialog,
  PositionStructureDialog,
} from "@/src/modules/hr/components/organization-structure-dialogs";
import { OrganizationStructureTree } from "@/src/modules/hr/components/organization-structure-tree";
import { OrganizationVisualChart } from "@/src/modules/hr/components/organization-visual-chart";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import type { OrganizationChartData } from "@/src/modules/hr/data/get-organization-chart";
import type { DepartmentRecord } from "@/src/modules/hr/data/get-people-structure";
import type { LeaveRoutingPreview } from "@/src/modules/hr/lib/leave-routing-preview";
import { applyBoardMemberVisibility } from "@/src/modules/hr/lib/organization-chart-governance";
import { measureOrgChartPrintScale, ORG_CHART_PRINT_PAGE_STYLE } from "@/src/modules/hr/lib/organization-chart-print";
import {
  buildOrganizationDiagramView,
  flattenOrganizationPositions,
  getEligibleReportingManagers,
  type OrganizationDiagramView,
  type OrganizationSelection,
} from "@/src/modules/hr/lib/organization-chart-view";
import { peopleWithoutBackup, type CoverDirectory, type OrganizationTab } from "@/src/modules/hr/lib/organization-cover";
import type { OrganizationHierarchyHealth } from "@/src/modules/hr/lib/organization-hierarchy-health";
import {
  GOVERNANCE_CHART_UNIT_ID,
  isGovernanceChartGroup,
  isGovernanceChartUnitId,
} from "@/src/modules/hr/lib/position-chart-group";


type PeopleOrganizationWorkspaceProps = {
  departments: DepartmentRecord[];
  chartData: OrganizationChartData;
  canManage: boolean;
  initialSelection?: OrganizationSelection;
  initialTab: OrganizationTab;
  hierarchyHealth: OrganizationHierarchyHealth;
  coverDirectory: CoverDirectory;
  leaveRoutingPreview?: LeaveRoutingPreview | null;
  /** Current uploaded job description per position id. */
  jobDescriptions?: Record<string, JobDescriptionFileView>;
};

const reportingInitialState: PositionReportingFormState = { status: "idle", message: "" };
const assignmentReportingInitialState: AssignmentReportingFormState = { status: "idle", message: "" };

function withPrintBoardVisibility(
  view: OrganizationDiagramView,
  includeBoardMembers: boolean | null,
): OrganizationDiagramView {
  if (includeBoardMembers === null || includeBoardMembers) return view;
  return { ...view, roots: applyBoardMemberVisibility(view.roots, false) };
}

function parseInitialSelection(
  departments: DepartmentRecord[],
  initialSelection?: OrganizationSelection,
): OrganizationSelection {
  if (initialSelection?.type === "department") {
    return departments.some((d) => d.id === initialSelection.departmentId) ? initialSelection : { type: "org" };
  }
  if (initialSelection?.type === "position") {
    return departments.some((d) => d.positions.some((p) => p.id === initialSelection.positionId))
      ? initialSelection
      : { type: "org" };
  }
  return { type: "org" };
}

const TABS: { value: OrganizationTab; label: string; icon: LucideIcon }[] = [
  { value: "chart", label: "Chart", icon: Network },
  { value: "structure", label: "Departments and positions", icon: ListTree },
  { value: "attention", label: "Needs attention", icon: AlertTriangle },
];

export function PeopleOrganizationWorkspace({
  departments,
  chartData,
  canManage,
  initialSelection,
  initialTab,
  hierarchyHealth,
  coverDirectory,
  leaveRoutingPreview = null,
  jobDescriptions = {},
}: PeopleOrganizationWorkspaceProps) {
  const router = useRouter();
  const [tab, setTab] = useState<OrganizationTab>(initialTab);
  const [selection, setSelection] = useState<OrganizationSelection>(() =>
    parseInitialSelection(departments, initialSelection),
  );
  // The details panel opens for a position picked anywhere on the page.
  const [panelOpen, setPanelOpen] = useState(initialSelection?.type === "position");
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);
  const [chartView, setChartView] = useState<"people" | "positions">("people");
  /** The person whose approval path window is open. */
  const [pathTarget, setPathTarget] = useState<{ positionId: string; assignmentId: string } | null>(null);
  const [departmentDialogOpen, setDepartmentDialogOpen] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState<DepartmentRecord | null>(null);
  const [positionDialogOpen, setPositionDialogOpen] = useState(false);
  const [positionDialogDepartmentId, setPositionDialogDepartmentId] = useState<string | undefined>();
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [chartFullscreenOpen, setChartFullscreenOpen] = useState(false);
  const [printIncludeBoardMembers, setPrintIncludeBoardMembers] = useState(true);
  const [printBoardOverride, setPrintBoardOverride] = useState<boolean | null>(null);
  const [editingPosition, setEditingPosition] = useState<{
    id: string;
    title: string;
    authority: "NONE" | "JUNIOR" | "SENIOR" | "MANAGER" | "GENERAL_MANAGER";
    code: string | null;
    description: string | null;
    systemRoleCode: string | null;
    isActive: boolean;
    updatedAt: string;
    departmentName: string;
  } | null>(null);

  function writeUrl(nextTab: OrganizationTab, nextSelection: OrganizationSelection) {
    const params = new URLSearchParams();
    if (nextTab !== "chart") params.set("tab", nextTab);
    if (nextSelection.type === "department") params.set("department", nextSelection.departmentId);
    if (nextSelection.type === "position") params.set("position", nextSelection.positionId);
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    router.replace(`/people/structure${suffix}`, { scroll: false });
  }

  function chooseTab(next: OrganizationTab) {
    setTab(next);
    writeUrl(next, selection);
  }

  function updateSelection(next: OrganizationSelection, options?: { assignmentId?: string | null }) {
    setSelection(next);
    setAssignDialogOpen(false);
    setSelectedAssignmentId(options?.assignmentId ?? null);
    writeUrl(tab, next);
  }

  function openPosition(positionId: string, assignmentId?: string) {
    if (isGovernanceChartUnitId(positionId)) {
      updateSelection({ type: "org" });
      setPanelOpen(false);
      return;
    }
    updateSelection({ type: "position", positionId }, { assignmentId: assignmentId ?? null });
    setPanelOpen(true);
  }

  function closePanel() {
    setPanelOpen(false);
    // Keep the department in view on the structure tab; clear on the chart.
    const department = selectedDepartment;
    updateSelection(tab === "structure" && department ? { type: "department", departmentId: department.id } : { type: "org" });
  }

  const chartPositionById = useMemo(() => flattenOrganizationPositions(chartData), [chartData]);

  const selectedDepartment =
    selection.type === "department"
      ? departments.find((d) => d.id === selection.departmentId)
      : selection.type === "position"
        ? departments.find((d) => d.positions.some((p) => p.id === selection.positionId))
        : undefined;

  const selectedPositionRecord =
    selection.type === "position" && selectedDepartment
      ? selectedDepartment.positions.find((item) => item.id === selection.positionId)
      : undefined;
  const selectedPosition =
    selectedPositionRecord && selectedDepartment
      ? { ...selectedPositionRecord, departmentId: selectedDepartment.id, departmentName: selectedDepartment.name }
      : undefined;

  const selectedChartPosition = selectedPosition ? (chartPositionById.get(selectedPosition.id) ?? null) : null;

  const diagramView = useMemo(
    () =>
      // A picked position is highlighted on the whole chart, not zoomed into.
      buildOrganizationDiagramView(
        chartData,
        selection.type === "department" ? selection : { type: "org" },
        selectedDepartment?.name,
      ),
    [chartData, selection, selectedDepartment?.name],
  );
  const fullscreenDiagramView = useMemo(() => buildOrganizationDiagramView(chartData, { type: "org" }, undefined), [chartData]);
  const printAwareDiagramView = useMemo(
    () => withPrintBoardVisibility(diagramView, printBoardOverride),
    [diagramView, printBoardOverride],
  );
  const printAwareFullscreenDiagramView = useMemo(
    () => withPrintBoardVisibility(fullscreenDiagramView, printBoardOverride),
    [fullscreenDiagramView, printBoardOverride],
  );

  const withoutCover = useMemo(
    () => peopleWithoutBackup(chartPositionById, coverDirectory),
    [chartPositionById, coverDirectory],
  );
  const pathPosition = pathTarget ? chartPositionById.get(pathTarget.positionId) : undefined;
  const pathHolder = pathPosition?.holders.find((holder) => holder.assignmentId === pathTarget?.assignmentId);
  // Board seats sit outside the reporting structure: not "needs attention".
  const staffHealth = useMemo<OrganizationHierarchyHealth>(() => {
    const issues = hierarchyHealth.issues.filter((issue) => {
      const position = chartPositionById.get(issue.positionId);
      return !position || !(isGovernanceChartGroup(position.chartGroup) || position.isChartUnit);
    });
    return { ...hierarchyHealth, issues, issueCount: issues.length };
  }, [hierarchyHealth, chartPositionById]);
  const attentionCount = organizationAttentionCount(staffHealth);
  const noManagerCount = staffHealth.issues.filter(
    (issue) => issue.kind === "MISSING_REPORTS_TO" || issue.kind === "BROKEN_REPORTS_TO",
  ).length;
  const peopleCount = useMemo(() => {
    const ids = new Set<string>();
    for (const position of chartPositionById.values()) {
      if (isGovernanceChartGroup(position.chartGroup) || position.isChartUnit) continue;
      for (const holder of position.holders) ids.add(holder.employeeId);
    }
    return ids.size;
  }, [chartPositionById]);

  async function linkReportingFromChart(input: { positionId: string; reportsToPositionId: string }) {
    if (isGovernanceChartUnitId(input.reportsToPositionId)) {
      toast.error("Drop onto a real position, not the Board card.");
      return;
    }
    const position = chartPositionById.get(input.positionId);
    if (!position) {
      toast.error("That position is not on the chart.");
      return;
    }
    if (!getEligibleReportingManagers(input.positionId, chartPositionById).some((item) => item.id === input.reportsToPositionId)) {
      toast.error("That would make a position report to someone below it.");
      return;
    }
    const formData = new FormData();
    formData.set("positionId", input.positionId);
    formData.set("reportsToPositionId", input.reportsToPositionId);
    formData.set("updatedAt", position.updatedAt);
    formData.set("returnTo", "");
    const result = await updatePositionReporting(reportingInitialState, formData);
    if (result.status === "success") {
      toast.success(result.message);
      router.refresh();
      return;
    }
    toast.error(result.message || "Could not change who this position reports to.");
  }

  async function linkHolderReportingFromChart(input: {
    assignmentId: string;
    seatPositionId: string;
    reportsToPositionId: string;
  }) {
    if (isGovernanceChartUnitId(input.reportsToPositionId)) {
      toast.error("Drop onto a real position, not the Board card.");
      return;
    }
    if (input.seatPositionId === input.reportsToPositionId) {
      toast.error("Someone cannot report to their own position.");
      return;
    }
    const manager = chartPositionById.get(input.reportsToPositionId);
    if (!manager || manager.isChartUnit) {
      toast.error("That position is not on the chart.");
      return;
    }
    const formData = new FormData();
    formData.set("assignmentId", input.assignmentId);
    formData.set("reportsToPositionId", input.reportsToPositionId);
    const result = await updateAssignmentReporting(assignmentReportingInitialState, formData);
    if (result.status === "success") {
      toast.success(result.message);
      router.refresh();
      return;
    }
    toast.error(result.message || "Could not change who this person reports to.");
  }

  function printOrganizationChart() {
    if (tab !== "chart") {
      chooseTab("chart");
    }
    setPanelOpen(false);
    flushSync(() => {
      setPrintBoardOverride(printIncludeBoardMembers ? null : false);
    });
    const runPrint = () => {
      const pageStyle = document.createElement("style");
      pageStyle.setAttribute("data-org-chart-print-page", "");
      pageStyle.textContent = ORG_CHART_PRINT_PAGE_STYLE;
      document.head.appendChild(pageStyle);
      const fit = document.querySelector(".org-chart-print-root .org-chart-print-fit") as HTMLElement | null;
      document.documentElement.style.removeProperty("--org-chart-print-scale");
      const width = Math.max(fit?.scrollWidth ?? 0, fit?.offsetWidth ?? 0, 1);
      const height = Math.max(fit?.scrollHeight ?? 0, fit?.offsetHeight ?? 0, 1);
      document.documentElement.style.setProperty("--org-chart-print-scale", String(measureOrgChartPrintScale(width, height)));
      document.body.classList.add("printing-org-chart");
      const cleanup = () => {
        document.body.classList.remove("printing-org-chart");
        document.documentElement.style.removeProperty("--org-chart-print-scale");
        pageStyle.remove();
        setPrintBoardOverride(null);
        window.removeEventListener("afterprint", cleanup);
      };
      window.addEventListener("afterprint", cleanup);
      window.print();
      window.setTimeout(cleanup, 1000);
    };
    window.requestAnimationFrame(() => {
      window.setTimeout(runPrint, 50);
    });
  }

  function openNewDepartment() {
    setEditingDepartment(null);
    setDepartmentDialogOpen(true);
  }

  function openEditDepartment(department: DepartmentRecord) {
    setEditingDepartment(department);
    setDepartmentDialogOpen(true);
  }

  function openNewPosition(departmentId?: string) {
    setEditingPosition(null);
    setPositionDialogDepartmentId(departmentId ?? selectedDepartment?.id);
    setPositionDialogOpen(true);
  }

  function openEditPosition() {
    if (!selectedPosition) return;
    setEditingPosition({
      id: selectedPosition.id,
      title: selectedPosition.title,
      authority: selectedPosition.authority,
      code: selectedPosition.code,
      description: selectedPosition.description,
      systemRoleCode: selectedPosition.systemRoleCode,
      isActive: selectedPosition.isActive,
      updatedAt: selectedPosition.updatedAt,
      departmentName: selectedPosition.departmentName,
    });
    setPositionDialogOpen(true);
  }

  function openAssign(positionId: string) {
    updateSelection({ type: "position", positionId });
    setPanelOpen(false);
    setAssignDialogOpen(true);
  }

  function handleStructureSaved(kind: "department" | "position", entityId?: string) {
    router.refresh();
    if (!entityId) return;
    if (kind === "department") {
      updateSelection({ type: "department", departmentId: entityId });
      return;
    }
    openPosition(entityId);
  }

  const overflowItems: OverflowMenuItem[] = [
    ...(canManage
      ? ([
          { key: "new-position", label: "New position", disabled: departments.length === 0, onSelect: () => openNewPosition() },
        ] satisfies OverflowMenuItem[])
      : []),
    { key: "print", label: "Print chart", onSelect: printOrganizationChart },
  ];

  const tile = (input: {
    label: string;
    value: number;
    icon: LucideIcon;
    target: OrganizationTab;
    emphasize?: boolean;
    hint?: string;
  }) => (
    <button
      type="button"
      onClick={() => chooseTab(input.target)}
      className="rounded-xl text-left transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:-translate-y-px"
      aria-label={`${input.label}: ${input.value}. Show ${TABS.find((t) => t.value === input.target)?.label}`}
    >
      <HubMetricTile label={input.label} value={input.value} icon={input.icon} emphasize={input.emphasize} hint={input.hint} />
    </button>
  );

  return (
    <PageShell size="lg">
      <PeoplePageHeader
        title="Organization"
        description="Who reports to whom, and each person's leave approval path."
        actions={
          <>
            {canManage ? (
              <Button type="button" onClick={openNewDepartment}>
                <Plus />
                New department
              </Button>
            ) : null}
            <OverflowMenu label="Organization actions" items={overflowItems} />
          </>
        }
      />

      <HubMetricGrid columns={5}>
        {tile({ label: "Departments", value: chartData.totals.departments, icon: Building2, target: "structure" })}
        {tile({ label: "Positions", value: chartData.totals.positions, icon: BriefcaseBusiness, target: "structure", hint: `${peopleCount} people` })}
        {tile({ label: "Vacant", value: chartData.totals.vacantPositions, icon: UserX, target: "attention", emphasize: true })}
        {tile({ label: "No manager set", value: noManagerCount, icon: AlertTriangle, target: "attention", emphasize: true })}
        {tile({ label: "No backup approver", value: withoutCover.length, icon: ShieldCheck, target: "attention" })}
      </HubMetricGrid>

      <div
        role="tablist"
        aria-label="Organization views"
        className="inline-flex max-w-full flex-wrap gap-1 self-start rounded-lg border border-border/70 bg-muted/30 p-1 print:hidden"
      >
        {TABS.map((item) => {
          const active = tab === item.value;
          const Icon = item.icon;
          const count = item.value === "attention" ? attentionCount : null;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`org-tab-${item.value}`}
              onClick={() => chooseTab(item.value)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors",
                active
                  ? "bg-background font-medium text-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0 opacity-70" />
              {item.label}
              {count ? (
                <span className="rounded-full bg-warning/15 px-1.5 text-xs text-warning-ink tabular-nums">{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {tab === "chart" ? (
        <section className={chartFullscreenOpen ? "space-y-3" : "org-chart-print-root space-y-3"} role="tabpanel" aria-label="Chart">
          <div className="org-chart-print-hide flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[0.9375rem] font-semibold text-heading">{diagramView.title}</h2>
              <p className="text-xs text-muted-foreground">
                {chartView === "people"
                  ? "Everyone under the person they report to. Click a person for their approval path."
                  : "Positions and how they report. Click a box for its details."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Chart view" className="inline-flex rounded-lg border border-border bg-muted/30 p-0.5">
                {(["people", "positions"] as const).map((view) => (
                  <button
                    key={view}
                    type="button"
                    aria-pressed={chartView === view}
                    data-testid={`org-view-${view}`}
                    onClick={() => setChartView(view)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs transition-colors",
                      chartView === view ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {view === "people" ? "People" : "Positions"}
                  </button>
                ))}
              </div>
              {selection.type === "department" && chartView === "positions" ? (
                <Button type="button" variant="outline" size="sm" onClick={() => updateSelection({ type: "org" })}>
                  Show whole organization
                </Button>
              ) : null}
              {chartView === "positions" ? (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    className="size-3.5 accent-foreground"
                    checked={printIncludeBoardMembers}
                    onChange={(event) => setPrintIncludeBoardMembers(event.target.checked)}
                  />
                  Print Board seats as shown
                </label>
              ) : null}
              <Button type="button" variant="outline" size="sm" onClick={printOrganizationChart}>
                <Printer />
                Print
              </Button>
              {chartView === "positions" ? (
                <OrganizationChartFullscreenTrigger
                  onClick={() => {
                    updateSelection({ type: "org" });
                    setChartFullscreenOpen(true);
                  }}
                />
              ) : null}
            </div>
          </div>
          <div className="org-chart-print-fit space-y-3">
            <p className="org-chart-print-only mb-1 hidden text-sm font-semibold tracking-wide uppercase">
              {printAwareDiagramView.title}
            </p>
            {chartView === "people" ? (
              <OrganizationPeopleChart
                positions={chartPositionById}
                directory={coverDirectory}
                selectedId={
                  pathTarget
                    ? `a:${pathTarget.assignmentId}`
                    : selection.type === "position"
                      ? `p:${selection.positionId}`
                      : null
                }
                onOpenPerson={(input) => setPathTarget(input)}
                onOpenVacant={(positionId) => openPosition(positionId)}
              />
            ) : (
            <OrganizationVisualChart
              roots={printAwareDiagramView.roots}
              highlightedPositionId={
                selection.type === "position" && selection.positionId !== GOVERNANCE_CHART_UNIT_ID
                  ? selection.positionId
                  : printAwareDiagramView.highlightedPositionId
              }
              highlightedAssignmentId={selectedAssignmentId}
              canEditReporting={canManage}
              onSelectPosition={(positionId) => openPosition(positionId)}
              onSelectHolder={(input) => setPathTarget(input)}
              onLinkReporting={linkReportingFromChart}
              onLinkHolderReporting={linkHolderReportingFromChart}
            />
            )}
          </div>
        </section>
      ) : null}

      {tab === "structure" ? (
        <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]" role="tabpanel" aria-label="Departments and positions">
          <aside>
            <OrganizationStructureTree
              departments={departments}
              selection={selection}
              onSelect={(next) => (next.type === "position" ? openPosition(next.positionId) : updateSelection(next))}
              canManage={canManage}
              onEditDepartment={openEditDepartment}
            />
          </aside>

          <div className="min-w-0">
            {selectedDepartment ? (
              <section className="nx-calm-card" data-testid="org-department">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold text-heading">
                      <Building2 className="size-4 text-muted-foreground" />
                      {selectedDepartment.name}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {selectedDepartment.positions.length} position{selectedDepartment.positions.length === 1 ? "" : "s"}
                      {selectedDepartment.code ? ` · ${selectedDepartment.code}` : ""}
                    </p>
                    {selectedDepartment.description ? (
                      <p className="mt-2 text-sm text-muted-foreground">{selectedDepartment.description}</p>
                    ) : null}
                  </div>
                  {canManage ? (
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" onClick={() => openNewPosition(selectedDepartment.id)}>
                        <Plus />
                        New position
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => openEditDepartment(selectedDepartment)}>
                        <Pencil />
                        Edit
                      </Button>
                      <DeleteDepartmentButton
                        departmentId={selectedDepartment.id}
                        departmentName={selectedDepartment.name}
                        size="sm"
                      />
                    </div>
                  ) : null}
                </div>

                {selectedDepartment.positions.length === 0 ? (
                  <p className="mt-4 text-sm text-muted-foreground">
                    No positions yet.{canManage ? " Add one with New position." : ""}
                  </p>
                ) : (
                  <ul className="mt-4 divide-y divide-border rounded-lg border border-border">
                    {selectedDepartment.positions.map((position) => {
                      const chartPosition = chartPositionById.get(position.id);
                      const holders = chartPosition?.holders ?? [];
                      const usual = position.reportsToPositionId ? chartPositionById.get(position.reportsToPositionId) : null;
                      const personalLines = holders.flatMap((holder) => {
                        if (
                          !holder.reportsToPositionId ||
                          holder.reportsToPositionId === position.reportsToPositionId
                        ) {
                          return [];
                        }
                        const officer =
                          chartPositionById.get(holder.reportsToPositionId)?.title ??
                          "another officer";
                        const name = holder.preferredName ?? holder.employeeName;
                        return [`${name} reports to ${officer}`];
                      });
                      return (
                        <li key={position.id}>
                          <button
                            type="button"
                            className="flex w-full flex-col gap-1 px-3 py-2.5 text-left transition-colors hover:bg-muted/40 sm:flex-row sm:items-center sm:justify-between"
                            onClick={() => openPosition(position.id)}
                          >
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-heading">{position.title}</span>
                              <span className={cn("block text-xs", holders.length ? "text-muted-foreground" : "text-warning-ink")}>
                                {holders.length
                                  ? holders.map((h) => h.preferredName ?? h.employeeName).join(", ")
                                  : "Vacant"}
                              </span>
                            </span>
                            <span className="text-right">
                              <span className={cn("block text-xs", usual ? "text-muted-foreground" : "font-medium text-warning-ink")}>
                                {usual ? `Usual line · ${usual.title}` : "No manager set"}
                              </span>
                              {personalLines.map((line) => (
                                <span key={line} className="block text-xs text-foreground/80">
                                  {line}
                                </span>
                              ))}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            ) : (
              <section className="nx-calm-card">
                <h2 className="text-[0.9375rem] font-semibold text-heading">Departments</h2>
                {departments.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    No departments yet.{canManage ? " Create the first one with New department." : ""}
                  </p>
                ) : (
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {departments.map((department) => (
                      <li key={department.id}>
                        <button
                          type="button"
                          onClick={() => updateSelection({ type: "department", departmentId: department.id })}
                          className="w-full rounded-lg border border-border px-3 py-2 text-left transition-colors hover:bg-muted/40"
                        >
                          <span className="block text-sm font-medium text-heading">{department.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {department.positions.length} position{department.positions.length === 1 ? "" : "s"} ·{" "}
                            {department.employeeCount} {department.employeeCount === 1 ? "person" : "people"}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        </div>
      ) : null}

      {tab === "attention" ? (
        <div role="tabpanel" aria-label="Needs attention">
          <OrganizationAttentionList
            health={staffHealth}
            withoutCover={withoutCover}
            canManage={canManage}
            onOpenPosition={(positionId) => openPosition(positionId)}
            onAssign={openAssign}
            onOpenPath={(input) => setPathTarget(input)}
          />
        </div>
      ) : null}

      <Drawer
        open={panelOpen && Boolean(selectedChartPosition)}
        onOpenChange={(open) => {
          if (!open) closePanel();
        }}
        width="lg"
        title={selectedChartPosition?.title ?? "Position"}
        description={selectedDepartment?.name}
      >
        {selectedChartPosition ? (
          <OrganizationPositionDetails
            position={selectedChartPosition}
            positions={chartPositionById}
            directory={coverDirectory}
            canManage={canManage}
            leaveRoutingPreview={leaveRoutingPreview}
            jobDescription={jobDescriptions[selectedChartPosition.id] ?? null}
            onAssign={() => {
              setPanelOpen(false);
              setAssignDialogOpen(true);
            }}
            onEditPosition={openEditPosition}
            onDeleted={() => {
              setPanelOpen(false);
              updateSelection({ type: "org" });
            }}
            onSelectPosition={(positionId) => openPosition(positionId)}
            onOpenPath={(assignmentId) => setPathTarget({ positionId: selectedChartPosition.id, assignmentId })}
          />
        ) : null}
      </Drawer>

      {pathPosition && pathHolder ? (
        <ApprovalPathDialog
          key={pathHolder.assignmentId}
          open
          onOpenChange={(open) => {
            if (!open) setPathTarget(null);
          }}
          position={pathPosition}
          holder={pathHolder}
          positions={chartPositionById}
          directory={coverDirectory}
          canManage={canManage}
        />
      ) : null}

      {canManage ? (
        <>
          <DepartmentStructureDialog
            open={departmentDialogOpen}
            onOpenChange={(open) => {
              setDepartmentDialogOpen(open);
              if (!open) setEditingDepartment(null);
            }}
            department={editingDepartment}
            onSuccess={(entityId) => handleStructureSaved("department", entityId)}
          />
          <PositionStructureDialog
            open={positionDialogOpen}
            onOpenChange={(open) => {
              setPositionDialogOpen(open);
              if (!open) setEditingPosition(null);
            }}
            departments={departments}
            defaultDepartmentId={positionDialogDepartmentId}
            position={editingPosition}
            onSuccess={(entityId) => handleStructureSaved("position", entityId)}
          />
          {selectedPosition ? (
            <AttachEmployeeToPositionDialog
              open={assignDialogOpen}
              onOpenChange={setAssignDialogOpen}
              positionId={selectedPosition.id}
              positionTitle={selectedPosition.title}
              departmentName={selectedPosition.departmentName}
              onSuccess={() => router.refresh()}
            />
          ) : null}
        </>
      ) : null}

      <OrganizationChartFullscreen
        open={chartFullscreenOpen}
        onOpenChange={setChartFullscreenOpen}
        title={printAwareFullscreenDiagramView.title}
        description={printAwareFullscreenDiagramView.description}
        diagramView={printAwareFullscreenDiagramView}
        highlightedPositionId={
          selection.type === "position" && selection.positionId !== GOVERNANCE_CHART_UNIT_ID ? selection.positionId : null
        }
        highlightedAssignmentId={selectedAssignmentId}
        canManage={canManage}
        positionActionsOpen={panelOpen || Boolean(pathTarget)}
        onSelectPosition={(positionId) => openPosition(positionId)}
        onSelectHolder={(input) => setPathTarget(input)}
        onLinkReporting={linkReportingFromChart}
        onLinkHolderReporting={linkHolderReportingFromChart}
        onShowWholeOrganization={() => updateSelection({ type: "org" })}
        onNewPosition={() => openNewPosition(selectedPosition?.departmentId ?? selectedDepartment?.id)}
        onPrintChart={printOrganizationChart}
        printIncludeBoardMembers={printIncludeBoardMembers}
        onPrintIncludeBoardMembersChange={setPrintIncludeBoardMembers}
      />
    </PageShell>
  );
}
