"use client";

import { HelpHint } from "@/src/components/ui/help-hint";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import {
  BriefcaseBusiness,
  Building2,
  Network,
  Pencil,
  Plus,
  Printer,
  Save,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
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
import { DeletePositionButton } from "@/src/modules/hr/components/delete-position-button";
import { InlineAssignmentReportingForm } from "@/src/modules/hr/components/inline-assignment-reporting-form";
import { LeaveRoutingPreviewPanel } from "@/src/modules/hr/components/leave-routing-preview-panel";
import { OrganizationHierarchyHealthPanel } from "@/src/modules/hr/components/organization-hierarchy-health-panel";
import { OrganizationStructureTree } from "@/src/modules/hr/components/organization-structure-tree";
import {
  DepartmentStructureDialog,
  PositionStructureDialog,
} from "@/src/modules/hr/components/organization-structure-dialogs";
import {
  OrganizationChartFullscreen,
  OrganizationChartFullscreenTrigger,
} from "@/src/modules/hr/components/organization-chart-fullscreen";
import { OrganizationPositionActionsDialog } from "@/src/modules/hr/components/organization-position-actions-dialog";
import { OrganizationVisualChart } from "@/src/modules/hr/components/organization-visual-chart";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import type { OrganizationChartData } from "@/src/modules/hr/data/get-organization-chart";
import type { DepartmentRecord } from "@/src/modules/hr/data/get-people-structure";
import type { LeaveRoutingPreview } from "@/src/modules/hr/lib/leave-routing-preview";
import type { OrganizationHierarchyHealth } from "@/src/modules/hr/lib/organization-hierarchy-health";
import { applyBoardMemberVisibility } from "@/src/modules/hr/lib/organization-chart-governance";
import {
  buildOrganizationDiagramView,
  flattenOrganizationPositions,
  getEligibleReportingManagers,
  type OrganizationDiagramView,
  type OrganizationSelection,
} from "@/src/modules/hr/lib/organization-chart-view";
import {
  measureOrgChartPrintScale,
  ORG_CHART_PRINT_PAGE_STYLE,
} from "@/src/modules/hr/lib/organization-chart-print";
import {
  GOVERNANCE_CHART_UNIT_ID,
  isGovernanceChartGroup,
  isGovernanceChartUnitId,
} from "@/src/modules/hr/lib/position-chart-group";

function withPrintBoardVisibility(
  view: OrganizationDiagramView,
  includeBoardMembers: boolean | null,
): OrganizationDiagramView {
  if (includeBoardMembers === null || includeBoardMembers) {
    return view;
  }

  return {
    ...view,
    roots: applyBoardMemberVisibility(view.roots, false),
  };
}

type PeopleOrganizationWorkspaceProps = {
  departments: DepartmentRecord[];
  chartData: OrganizationChartData;
  canManage: boolean;
  initialSelection?: OrganizationSelection;
  hierarchyHealth: OrganizationHierarchyHealth;
  leaveRoutingPreview?: LeaveRoutingPreview | null;
};

const reportingInitialState: PositionReportingFormState = {
  status: "idle",
  message: "",
};

const assignmentReportingInitialState: AssignmentReportingFormState = {
  status: "idle",
  message: "",
};

function parseInitialSelection(
  departments: DepartmentRecord[],
  initialSelection?: OrganizationSelection,
): OrganizationSelection {
  if (!initialSelection) {
    return { type: "org" };
  }

  if (initialSelection.type === "department") {
    const exists = departments.some(
      (department) => department.id === initialSelection.departmentId,
    );

    return exists ? initialSelection : { type: "org" };
  }

  if (initialSelection.type === "position") {
    const exists = departments.some((department) =>
      department.positions.some(
        (position) => position.id === initialSelection.positionId,
      ),
    );

    return exists ? initialSelection : { type: "org" };
  }

  return { type: "org" };
}

function InlineReportingForm({
  positionId,
  updatedAt,
  reportsToPositionId,
  availableManagers,
}: {
  positionId: string;
  updatedAt: string;
  reportsToPositionId: string | null;
  availableManagers: {
    id: string;
    title: string;
    code: string | null;
    departmentName: string;
    holderNames: string[];
  }[];
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    updatePositionReporting,
    reportingInitialState,
  );

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }

    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "conflict") {
      toast.warning(state.message);
    }
  }, [state, router]);

  return (
    <form
      key={`${positionId}-${updatedAt}`}
      action={action}
      className="space-y-4"
    >
      <input type="hidden" name="positionId" value={positionId} />
      <input type="hidden" name="updatedAt" value={updatedAt} />

      <div>
        <FieldLabel htmlFor="reportsToPositionId">
          Reports to position
        </FieldLabel>
        <select
          id="reportsToPositionId"
          name="reportsToPositionId"
          defaultValue={reportsToPositionId ?? ""}
          className="mt-2 flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
        >
          <option value="">No reporting position — top level</option>
          {availableManagers.map((manager) => (
            <option key={manager.id} value={manager.id}>
              {manager.title}
              {manager.code ? ` (${manager.code})` : ""}
              {" · "}
              {manager.departmentName}
              {manager.holderNames.length > 0
                ? ` · ${manager.holderNames.join(", ")}`
                : " · Vacant"}
            </option>
          ))}
        </select>
        <FieldHint>
          Positions below this position are excluded to prevent circular
          reporting relationships.
        </FieldHint>
      </div>

      {(state.status === "error" || state.status === "conflict") && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
        >
          {state.message}
        </div>
      )}

      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save reporting line"}
      </Button>
    </form>
  );
}

export function PeopleOrganizationWorkspace({
  departments,
  chartData,
  canManage,
  initialSelection,
  hierarchyHealth,
  leaveRoutingPreview = null,
}: PeopleOrganizationWorkspaceProps) {
  const router = useRouter();
  const [selection, setSelection] = useState<OrganizationSelection>(() =>
    parseInitialSelection(departments, initialSelection),
  );
  const [departmentDialogOpen, setDepartmentDialogOpen] = useState(false);
  const [editingDepartment, setEditingDepartment] =
    useState<DepartmentRecord | null>(null);
  const [positionDialogOpen, setPositionDialogOpen] = useState(false);
  const [positionDialogDepartmentId, setPositionDialogDepartmentId] = useState<
    string | undefined
  >();
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [chartFullscreenOpen, setChartFullscreenOpen] = useState(false);
  /**
   * Print option — when true, print keeps the chart’s Board minimize/expand
   * state. When false, force-hide governance seats for print (ops stay).
   */
  const [printIncludeBoardMembers, setPrintIncludeBoardMembers] =
    useState(true);
  /** Non-null while preparing/printing so the chart can collapse board seats. */
  const [printBoardOverride, setPrintBoardOverride] = useState<boolean | null>(
    null,
  );
  const [positionActionsOpen, setPositionActionsOpen] = useState(false);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<
    string | null
  >(null);
  const [editingPosition, setEditingPosition] = useState<{
    id: string;
    title: string;
    code: string | null;
    description: string | null;
    systemRoleCode: string | null;
    isActive: boolean;
    updatedAt: string;
    departmentName: string;
  } | null>(null);
  function updateSelection(
    nextSelection: OrganizationSelection,
    options?: { assignmentId?: string | null },
  ) {
    setSelection(nextSelection);
    setAssignDialogOpen(false);
    if (options && "assignmentId" in options) {
      setSelectedAssignmentId(options.assignmentId ?? null);
    } else {
      setSelectedAssignmentId(null);
    }

    const params = new URLSearchParams();

    if (nextSelection.type === "department") {
      params.set("department", nextSelection.departmentId);
    } else if (nextSelection.type === "position") {
      params.set("position", nextSelection.positionId);
    }

    const suffix = params.size > 0 ? `?${params.toString()}` : "";

    router.replace(`/people/structure${suffix}`, {
      scroll: false,
    });
  }

  const selectedDepartment = useMemo(() => {
    if (selection.type === "department") {
      return departments.find(
        (department) => department.id === selection.departmentId,
      );
    }

    if (selection.type === "position") {
      return departments.find((department) =>
        department.positions.some(
          (position) => position.id === selection.positionId,
        ),
      );
    }

    return undefined;
  }, [departments, selection]);

  const selectedPosition = useMemo(() => {
    if (selection.type !== "position" || !selectedDepartment) {
      return undefined;
    }

    const positionId = selection.positionId;
    const position = selectedDepartment.positions.find(
      (item) => item.id === positionId,
    );

    return position
      ? {
          ...position,
          departmentId: selectedDepartment.id,
          departmentName: selectedDepartment.name,
        }
      : undefined;
  }, [selectedDepartment, selection]);

  const chartPositionById = useMemo(
    () => flattenOrganizationPositions(chartData),
    [chartData],
  );

  const diagramView = useMemo(
    () =>
      buildOrganizationDiagramView(
        chartData,
        selection.type === "position" &&
          isGovernanceChartUnitId(selection.positionId)
          ? { type: "org" }
          : selection,
        selectedDepartment?.name,
      ),
    [chartData, selection, selectedDepartment?.name],
  );

  async function linkReportingFromChart(input: {
    positionId: string;
    reportsToPositionId: string;
  }) {
    if (isGovernanceChartUnitId(input.reportsToPositionId)) {
      toast.error("Drop onto a real position, not the Board unit card.");
      return;
    }

    const position = chartPositionById.get(input.positionId);
    if (!position) {
      toast.error("That position is not available on the chart.");
      return;
    }

    const eligible = getEligibleReportingManagers(
      input.positionId,
      chartPositionById,
    );
    if (!eligible.some((item) => item.id === input.reportsToPositionId)) {
      toast.error("That reporting link would create a cycle or is not allowed.");
      return;
    }

    const formData = new FormData();
    formData.set("positionId", input.positionId);
    formData.set("reportsToPositionId", input.reportsToPositionId);
    formData.set("updatedAt", position.updatedAt);
    formData.set("returnTo", "");

    const result = await updatePositionReporting(
      reportingInitialState,
      formData,
    );
    if (result.status === "success") {
      toast.success(result.message);
      router.refresh();
      return;
    }
    toast.error(result.message || "Could not update reporting line.");
  }

  async function linkHolderReportingFromChart(input: {
    assignmentId: string;
    seatPositionId: string;
    reportsToPositionId: string;
  }) {
    if (isGovernanceChartUnitId(input.reportsToPositionId)) {
      toast.error("Drop onto a real position, not the Board unit card.");
      return;
    }

    if (input.seatPositionId === input.reportsToPositionId) {
      toast.error("An employee cannot report to their own position seat.");
      return;
    }

    const manager = chartPositionById.get(input.reportsToPositionId);
    if (!manager || manager.isChartUnit) {
      toast.error("That reporting position is not available on the chart.");
      return;
    }

    const formData = new FormData();
    formData.set("assignmentId", input.assignmentId);
    formData.set("reportsToPositionId", input.reportsToPositionId);

    const result = await updateAssignmentReporting(
      assignmentReportingInitialState,
      formData,
    );
    if (result.status === "success") {
      toast.success(result.message);
      router.refresh();
      return;
    }
    toast.error(result.message || "Could not update employee reporting.");
  }

  const reportingOverview = useMemo(() => {
    return [...chartPositionById.values()]
      .filter(
        (position) =>
          position.isActive &&
          !position.isChartUnit &&
          !isGovernanceChartGroup(position.chartGroup),
      )
      .map((position) => {
        const missingReportsTo = !position.reportsToPositionId;
        const vacant = position.holders.length === 0;
        const reportsTo = position.reportsToPositionId
          ? chartPositionById.get(position.reportsToPositionId)
          : null;
        return {
          id: position.id,
          title: position.title,
          departmentName: position.departmentName,
          reportsToTitle: reportsTo?.title ?? null,
          missingReportsTo,
          vacant,
          holderLabel:
            position.holders.length === 0
              ? "Vacant"
              : position.holders
                  .map((holder) =>
                    holder.isActing
                      ? `${holder.employeeName} (acting)`
                      : holder.employeeName,
                  )
                  .join(", "),
          needsAttention: missingReportsTo || vacant,
        };
      })
      .sort((left, right) => {
        if (left.needsAttention !== right.needsAttention) {
          return left.needsAttention ? -1 : 1;
        }
        return left.title.localeCompare(right.title);
      });
  }, [chartPositionById]);

  const reportingGapCount = useMemo(
    () => reportingOverview.filter((row) => row.needsAttention).length,
    [reportingOverview],
  );

  const fullscreenDiagramView = useMemo(
    () =>
      buildOrganizationDiagramView(
        chartData,
        { type: "org" },
        undefined,
      ),
    [chartData],
  );

  const printAwareDiagramView = useMemo(
    () => withPrintBoardVisibility(diagramView, printBoardOverride),
    [diagramView, printBoardOverride],
  );

  const printAwareFullscreenDiagramView = useMemo(
    () => withPrintBoardVisibility(fullscreenDiagramView, printBoardOverride),
    [fullscreenDiagramView, printBoardOverride],
  );

  const selectedChartPosition = selectedPosition
    ? (chartPositionById.get(selectedPosition.id) ?? null)
    : null;

  const selectedHolder =
    selectedChartPosition?.holders.find(
      (holder) => holder.assignmentId === selectedAssignmentId,
    ) ??
    (selectedChartPosition?.holders.length === 1
      ? selectedChartPosition.holders[0]
      : null);

  const selectedPositionId = selectedPosition?.id ?? null;

  const availableManagers = useMemo(() => {
    if (!selectedPositionId) {
      return [];
    }

    return getEligibleReportingManagers(
      selectedPositionId,
      chartPositionById,
    ).map((manager) => ({
      id: manager.id,
      title: manager.title,
      code: manager.code,
      departmentName: manager.departmentName,
      holderNames: manager.holders.map((holder) => holder.employeeName),
    }));
  }, [selectedPositionId, chartPositionById]);

  const positionDefaultReportsToTitle = selectedPosition?.reportsToPositionId
    ? (chartPositionById.get(selectedPosition.reportsToPositionId)?.title ??
      null)
    : null;

  function selectChartPosition(positionId: string) {
    if (isGovernanceChartUnitId(positionId)) {
      updateSelection({ type: "org" });
      setPositionActionsOpen(false);
      return;
    }
    updateSelection({ type: "position", positionId });
    setPositionActionsOpen(true);
  }

  function selectChartHolder(input: {
    positionId: string;
    assignmentId: string;
  }) {
    updateSelection(
      {
        type: "position",
        positionId: input.positionId,
      },
      { assignmentId: input.assignmentId },
    );
    setPositionActionsOpen(true);
  }

  function printOrganizationChart() {
    setPositionActionsOpen(false);
    flushSync(() => {
      // Checked: leave roots alone so Board chevron/minimize state prints as-is.
      // Unchecked: strip governance seats for this print only (GM/staff remain).
      setPrintBoardOverride(printIncludeBoardMembers ? null : false);
    });

    const runPrint = () => {
      const pageStyle = document.createElement("style");
      pageStyle.setAttribute("data-org-chart-print-page", "");
      pageStyle.textContent = ORG_CHART_PRINT_PAGE_STYLE;
      document.head.appendChild(pageStyle);

      const fit = document.querySelector(
        ".org-chart-print-root .org-chart-print-fit",
      ) as HTMLElement | null;

      document.documentElement.style.removeProperty("--org-chart-print-scale");

      const width = Math.max(
        fit?.scrollWidth ?? 0,
        fit?.offsetWidth ?? 0,
        1,
      );
      const height = Math.max(
        fit?.scrollHeight ?? 0,
        fit?.offsetHeight ?? 0,
        1,
      );
      const scale = measureOrgChartPrintScale(width, height);
      document.documentElement.style.setProperty(
        "--org-chart-print-scale",
        String(scale),
      );

      document.body.classList.add("printing-org-chart");

      const cleanup = () => {
        document.body.classList.remove("printing-org-chart");
        document.documentElement.style.removeProperty(
          "--org-chart-print-scale",
        );
        pageStyle.remove();
        setPrintBoardOverride(null);
        window.removeEventListener("afterprint", cleanup);
      };

      window.addEventListener("afterprint", cleanup);
      window.print();
      // Fallback if afterprint does not fire in some browsers.
      window.setTimeout(cleanup, 1000);
    };

    // Let layout settle after board visibility change before measuring scale.
    window.requestAnimationFrame(() => {
      window.setTimeout(runPrint, 50);
    });
  }

  async function savePositionReporting(formData: FormData) {
    const result = await updatePositionReporting(
      reportingInitialState,
      formData,
    );
    if (result.status === "success") {
      toast.success(result.message);
      router.refresh();
      return;
    }
    if (result.status === "conflict") {
      toast.warning(result.message);
      return;
    }
    toast.error(result.message || "Could not update reporting line.");
  }

  function openNewDepartment() {
    setEditingDepartment(null);
    setDepartmentDialogOpen(true);
  }

  function openEditDepartment(department: DepartmentRecord) {
    setEditingDepartment(department);
    setDepartmentDialogOpen(true);
    updateSelection({ type: "department", departmentId: department.id });
  }

  function openNewPosition(departmentId?: string) {
    setEditingPosition(null);
    setPositionDialogDepartmentId(
      departmentId ??
        (selection.type === "department"
          ? selection.departmentId
          : selectedDepartment?.id),
    );
    setPositionDialogOpen(true);
  }

  function openEditPosition() {
    if (!selectedPosition) {
      return;
    }

    setEditingPosition({
      id: selectedPosition.id,
      title: selectedPosition.title,
      code: selectedPosition.code,
      description: selectedPosition.description,
      systemRoleCode: selectedPosition.systemRoleCode,
      isActive: selectedPosition.isActive,
      updatedAt: selectedPosition.updatedAt,
      departmentName: selectedPosition.departmentName,
    });
    setPositionDialogOpen(true);
  }

  function handleStructureSaved(kind: "department" | "position", entityId?: string) {
    router.refresh();

    if (!entityId) {
      return;
    }

    if (kind === "department") {
      updateSelection({ type: "department", departmentId: entityId });
      return;
    }

    updateSelection({ type: "position", positionId: entityId });
  }

  return (
    <PageShell size="lg">
      <PeoplePageHeader
        title="Organization"
        description="Tree, visual chart, and reporting lines in one place. Board seats appear as a unit; leave routing skips them."
        actions={
          <>
            {canManage ? (
              <Button type="button" onClick={openNewDepartment}>
                <Plus />
                New department
              </Button>
            ) : null}
            <OverflowMenu
              label="Organization actions"
              items={
                [
                  ...(canManage
                    ? ([
                        {
                          key: "job-descriptions",
                          label: "Job descriptions",
                          href: "/people/structure/job-descriptions",
                        },
                        {
                          key: "new-position",
                          label: "New position",
                          disabled: departments.length === 0,
                          onSelect: () => openNewPosition(),
                        },
                      ] satisfies OverflowMenuItem[])
                    : []),
                ] satisfies OverflowMenuItem[]
              }
            />
          </>
        }
      />

      <HubMetricGrid columns={5}>
        <HubMetricTile
          label="Departments"
          value={chartData.totals.departments}
          icon={Building2}
        />
        <HubMetricTile
          label="Positions"
          value={chartData.totals.positions}
          icon={BriefcaseBusiness}
        />
        <HubMetricTile
          label="Occupied"
          value={chartData.totals.occupiedPositions}
          icon={Network}
        />
        <HubMetricTile
          label="Vacant"
          value={chartData.totals.vacantPositions}
          icon={BriefcaseBusiness}
          emphasize
        />
        <HubMetricTile
          label="Acting assignments"
          value={chartData.totals.actingAssignments}
          icon={UserPlus}
        />
      </HubMetricGrid>

      <div className="grid gap-4 lg:grid-cols-2">
        <OrganizationHierarchyHealthPanel
          health={hierarchyHealth}
          onSelectPosition={(positionId) =>
            updateSelection({ type: "position", positionId })
          }
        />
        {selection.type === "position" &&
        leaveRoutingPreview?.subjectKey ===
          `position:${selection.positionId}` ? (
          <LeaveRoutingPreviewPanel preview={leaveRoutingPreview} />
        ) : (
          <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
            Select a position to preview leave routing (acting holders and
            escalation included).
          </div>
        )}
      </div>

      <section
        className={
          chartFullscreenOpen
            ? "space-y-3"
            : "org-chart-print-root space-y-3"
        }
      >
        <div className="org-chart-print-hide flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              {diagramView.title}
            </h2>
            <p className="text-xs text-muted-foreground">
              {diagramView.description}
            </p>
            <HelpHint label="Printing" className="mt-1">
              Print uses legal landscape and scales to fit one page. Browser
              URL/date footers are controlled in the print dialog.
            </HelpHint>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selection.type !== "org" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => updateSelection({ type: "org" })}
              >
                Show whole organization
              </Button>
            ) : null}
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-3.5 accent-foreground"
                checked={printIncludeBoardMembers}
                onChange={(event) =>
                  setPrintIncludeBoardMembers(event.target.checked)
                }
              />
              Print Board seats as shown
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={printOrganizationChart}
            >
              <Printer />
              Print chart
            </Button>
            <OrganizationChartFullscreenTrigger
              onClick={() => {
                updateSelection({ type: "org" });
                setChartFullscreenOpen(true);
              }}
            />
          </div>
        </div>
        <div className="org-chart-print-fit space-y-3">
          <p className="org-chart-print-only mb-1 hidden text-sm font-semibold tracking-wide uppercase">
            {printAwareDiagramView.title}
          </p>
          <OrganizationVisualChart
            roots={printAwareDiagramView.roots}
            highlightedPositionId={
              selection.type === "position" &&
              selection.positionId !== GOVERNANCE_CHART_UNIT_ID
                ? selection.positionId
                : printAwareDiagramView.highlightedPositionId
            }
            highlightedAssignmentId={selectedAssignmentId}
            canEditReporting={canManage}
            onSelectPosition={selectChartPosition}
            onSelectHolder={selectChartHolder}
            onLinkReporting={linkReportingFromChart}
            onLinkHolderReporting={linkHolderReportingFromChart}
          />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <aside>
          <p className="mb-2 text-sm font-semibold tracking-wide uppercase">
            Structure
          </p>

          <OrganizationStructureTree
            departments={departments}
            selection={selection}
            onSelect={updateSelection}
            canManage={canManage}
            onEditDepartment={openEditDepartment}
          />
        </aside>

        <div className="min-w-0 space-y-6">
          {selection.type === "org" && (
            <section className="rounded-xl border border-border bg-card p-4 shadow-card">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-[0.9375rem] font-semibold text-heading">
                    Reporting worklist
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Browse departments in the left tree. Use this list to fix
                    missing reports-to lines and vacant seats — click a row to
                    open the position panel.
                  </p>
                  {reportingGapCount > 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {reportingGapCount} position
                      {reportingGapCount === 1 ? "" : "s"} need attention
                      (missing manager or vacant).
                    </p>
                  ) : null}
                </div>
                {canManage ? (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" onClick={openNewDepartment}>
                      <Plus />
                      New department
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={departments.length === 0}
                      onClick={() => openNewPosition()}
                    >
                      <Plus />
                      New position
                    </Button>
                    <OrganizationChartFullscreenTrigger
                      onClick={() => {
                        updateSelection({ type: "org" });
                        setChartFullscreenOpen(true);
                      }}
                    />
                  </div>
                ) : (
                  <OrganizationChartFullscreenTrigger
                    onClick={() => {
                      updateSelection({ type: "org" });
                      setChartFullscreenOpen(true);
                    }}
                  />
                )}
              </div>

              {departments.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  No departments configured yet.
                  {canManage
                    ? " Create the first department to get started."
                    : ""}
                </p>
              ) : reportingOverview.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  No active operations positions to list yet.
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto rounded-xl border border-border">
                  <table className="w-full min-w-[36rem] text-left text-sm">
                    <thead className="border-b border-border bg-muted/40 text-xs tracking-wide text-muted-foreground uppercase">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">Position</th>
                        <th className="px-3 py-2.5 font-medium">Holder</th>
                        <th className="px-3 py-2.5 font-medium">
                          Department
                        </th>
                        <th className="px-3 py-2.5 font-medium">
                          Reports to
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportingOverview.map((row) => (
                        <tr
                          key={row.id}
                          className={
                            row.needsAttention
                              ? "border-b border-border bg-warning/8 last:border-b-0"
                              : "border-b border-border last:border-b-0"
                          }
                        >
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              className="text-left font-medium hover:underline"
                              onClick={() =>
                                updateSelection({
                                  type: "position",
                                  positionId: row.id,
                                })
                              }
                            >
                              {row.title}
                            </button>
                          </td>
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              className={
                                row.vacant
                                  ? "text-left text-warning-foreground hover:underline"
                                  : "text-left text-muted-foreground hover:underline"
                              }
                              onClick={() =>
                                updateSelection({
                                  type: "position",
                                  positionId: row.id,
                                })
                              }
                            >
                              {row.holderLabel}
                            </button>
                          </td>
                          <td className="px-3 py-3 text-muted-foreground">
                            {row.departmentName}
                          </td>
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              className={
                                row.missingReportsTo
                                  ? "text-left font-medium text-warning-foreground hover:underline"
                                  : "text-left hover:underline"
                              }
                              onClick={() =>
                                updateSelection({
                                  type: "position",
                                  positionId: row.id,
                                })
                              }
                            >
                              {row.reportsToTitle ?? "Set reports-to…"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {selectedDepartment && selection.type === "department" && (
            <section className="rounded-xl border border-border bg-card p-4 shadow-card">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-[0.9375rem] font-semibold text-heading">
                    Department
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <Building2 className="size-4 text-muted-foreground" />
                    <p className="font-medium">{selectedDepartment.name}</p>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {selectedDepartment.positions.length}
                    {" "}
                    position
                    {selectedDepartment.positions.length === 1 ? "" : "s"}
                    {selectedDepartment.code
                      ? ` · ${selectedDepartment.code}`
                      : ""}
                  </p>
                  {selectedDepartment.description ? (
                    <p className="mt-2 text-sm text-muted-foreground">
                      {selectedDepartment.description}
                    </p>
                  ) : null}
                </div>

                {canManage ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditDepartment(selectedDepartment)}
                    >
                      <Pencil />
                      Edit department
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => openNewPosition(selectedDepartment.id)}
                    >
                      <Plus />
                      New position
                    </Button>
                    <DeleteDepartmentButton
                      departmentId={selectedDepartment.id}
                      departmentName={selectedDepartment.name}
                      size="sm"
                    />
                  </div>
                ) : null}
              </div>

              <div className="mt-5">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Positions
                </p>

                {selectedDepartment.positions.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    No positions in this department yet.
                    {canManage
                      ? " Create a position, then set its reporting line."
                      : ""}
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
                    {selectedDepartment.positions.map((position) => {
                      const chartPosition = chartPositionById.get(position.id);
                      const vacant =
                        (chartPosition?.holders.length ??
                          position.employeeCount) === 0;
                      const missingReportsTo = !position.reportsToPositionId;
                      const reportsToTitle = position.reportsToPositionId
                        ? (chartPositionById.get(position.reportsToPositionId)
                            ?.title ?? "Unknown position")
                        : null;

                      return (
                        <li
                          key={position.id}
                          className={
                            vacant || missingReportsTo
                              ? "bg-warning/8"
                              : undefined
                          }
                        >
                          <button
                            type="button"
                            className="flex w-full flex-col gap-1 px-3 py-3 text-left transition-colors hover:bg-muted/20 sm:flex-row sm:items-center sm:justify-between"
                            onClick={() =>
                              updateSelection({
                                type: "position",
                                positionId: position.id,
                              })
                            }
                          >
                            <span className="min-w-0">
                              <span className="flex items-center gap-2">
                                <BriefcaseBusiness className="size-4 shrink-0 text-muted-foreground" />
                                <span className="font-medium">
                                  {position.title}
                                </span>
                              </span>
                              <span className="mt-1 block text-sm text-muted-foreground">
                                {vacant
                                  ? "Vacant — assign an employee"
                                  : `${position.employeeCount} employee${position.employeeCount === 1 ? "" : "s"}`}
                              </span>
                            </span>
                            <span
                              className={
                                missingReportsTo
                                  ? "text-sm font-medium text-warning-foreground"
                                  : "text-sm text-muted-foreground"
                              }
                            >
                              {reportsToTitle
                                ? `Reports to ${reportsToTitle}`
                                : "Set reports-to…"}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          )}

          {selectedPosition && selection.type === "position" && (
            <section className="rounded-xl border border-border bg-card p-4 shadow-card">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-[0.9375rem] font-semibold text-heading">
                    Position
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <BriefcaseBusiness className="size-4 text-muted-foreground" />
                    <p className="font-medium">{selectedPosition.title}</p>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {selectedPosition.departmentName}
                    {selectedPosition.code
                      ? ` · ${selectedPosition.code}`
                      : ""}
                  </p>
                  {selectedPosition.description ? (
                    <p className="mt-2 text-sm text-muted-foreground">
                      {selectedPosition.description}
                    </p>
                  ) : null}
                </div>

                {canManage ? (
                  <div className="flex flex-wrap gap-2">
                    {selectedPosition.isActive ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setAssignDialogOpen(true)}
                      >
                        <UserPlus />
                        Assign employee
                      </Button>
                    ) : null}
                    {selectedDepartment ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          openEditDepartment(selectedDepartment)
                        }
                      >
                        <Building2 />
                        Edit department
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={openEditPosition}
                    >
                      <Pencil />
                      Edit position
                    </Button>
                    {!isGovernanceChartUnitId(selectedPosition.id) &&
                    !isGovernanceChartGroup(
                      selectedChartPosition?.chartGroup ?? null,
                    ) ? (
                      <DeletePositionButton
                        positionId={selectedPosition.id}
                        positionTitle={selectedPosition.title}
                        size="sm"
                        onDeleted={() =>
                          updateSelection({
                            type: "department",
                            departmentId: selectedPosition.departmentId,
                          })
                        }
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>

              <p className="mt-3 text-sm text-muted-foreground">
                {selectedPosition.employeeCount}{" "}
                employee
                {selectedPosition.employeeCount === 1 ? "" : "s"} currently
                assigned
                {canManage && selectedPosition.isActive
                  ? ". Use Assign employee to attach someone to this seat."
                  : "."}
              </p>

              <div className="mt-5 rounded-xl border border-border p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Network className="size-4 text-muted-foreground" />
                  <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Position reporting default
                  </p>
                </div>

                {canManage ? (
                  <InlineReportingForm
                    positionId={selectedPosition.id}
                    updatedAt={selectedPosition.updatedAt}
                    reportsToPositionId={selectedPosition.reportsToPositionId}
                    availableManagers={availableManagers}
                  />
                ) : (
                  <p className="text-sm">
                    {selectedPosition.reportsToPositionId
                      ? (
                          <>
                            Reports to{" "}
                            <span className="font-medium">
                              {chartPositionById.get(
                                selectedPosition.reportsToPositionId,
                              )?.title ?? "Unknown position"}
                            </span>
                          </>
                        )
                      : (
                          <span className="text-muted-foreground">
                            Top level — no reporting position
                          </span>
                        )}
                  </p>
                )}
              </div>

              {selectedChartPosition &&
              selectedChartPosition.holders.length > 0 ? (
                <div className="mt-5 rounded-xl border border-border p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <UserPlus className="size-4 text-muted-foreground" />
                    <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                      Employee reporting
                      {selectedChartPosition.holders.length > 1
                        ? " (per person)"
                        : ""}
                    </p>
                  </div>
                  <p className="mb-3 text-xs text-muted-foreground">
                    Shared seats use per-employee reports-to for leave routing
                    and chart placement. Drag a person node onto a manager on
                    the chart, or set it here.
                  </p>

                  {selectedChartPosition.holders.length > 1 ? (
                    <div className="mb-3 flex flex-wrap gap-2">
                      {selectedChartPosition.holders.map((holder) => {
                        const isSelected =
                          selectedHolder?.assignmentId === holder.assignmentId;
                        return (
                          <Button
                            key={holder.assignmentId}
                            type="button"
                            size="sm"
                            variant={isSelected ? "default" : "outline"}
                            onClick={() =>
                              setSelectedAssignmentId(holder.assignmentId)
                            }
                          >
                            {holder.preferredName ?? holder.employeeName}
                            {holder.isActing ? " (acting)" : ""}
                            {holder.reportsToPositionId ? " · override" : ""}
                          </Button>
                        );
                      })}
                    </div>
                  ) : null}

                  {selectedHolder && canManage ? (
                    <InlineAssignmentReportingForm
                      assignmentId={selectedHolder.assignmentId}
                      employeeName={
                        selectedHolder.preferredName ??
                        selectedHolder.employeeName
                      }
                      reportsToPositionId={selectedHolder.reportsToPositionId}
                      positionDefaultReportsToId={
                        selectedPosition.reportsToPositionId
                      }
                      positionDefaultReportsToTitle={
                        positionDefaultReportsToTitle
                      }
                      availableManagers={availableManagers}
                    />
                  ) : selectedHolder ? (
                    <p className="text-sm">
                      {selectedHolder.reportsToPositionId
                        ? (
                            <>
                              Reports to{" "}
                              <span className="font-medium">
                                {chartPositionById.get(
                                  selectedHolder.reportsToPositionId,
                                )?.title ?? "Unknown position"}
                              </span>
                              <span className="text-muted-foreground">
                                {" "}
                                (assignment override)
                              </span>
                            </>
                          )
                        : (
                            <span className="text-muted-foreground">
                              Uses position default
                              {positionDefaultReportsToTitle
                                ? ` (${positionDefaultReportsToTitle})`
                                : ""}
                            </span>
                          )}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Select a person above (or expand the multi-holder card on
                      the chart) to set their reporting line.
                    </p>
                  )}
                </div>
              ) : null}
            </section>
          )}
        </div>
      </div>

      {canManage ? (
        <>
          <DepartmentStructureDialog
            open={departmentDialogOpen}
            onOpenChange={(open) => {
              setDepartmentDialogOpen(open);
              if (!open) {
                setEditingDepartment(null);
              }
            }}
            department={editingDepartment}
            onSuccess={(entityId) =>
              handleStructureSaved("department", entityId)
            }
          />

          <PositionStructureDialog
            open={positionDialogOpen}
            onOpenChange={(open) => {
              setPositionDialogOpen(open);
              if (!open) {
                setEditingPosition(null);
              }
            }}
            departments={departments}
            defaultDepartmentId={positionDialogDepartmentId}
            position={editingPosition}
            onSuccess={(entityId) =>
              handleStructureSaved("position", entityId)
            }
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
          selection.type === "position" &&
          selection.positionId !== GOVERNANCE_CHART_UNIT_ID
            ? selection.positionId
            : null
        }
        highlightedAssignmentId={selectedAssignmentId}
        canManage={canManage}
        positionActionsOpen={positionActionsOpen}
        onSelectPosition={selectChartPosition}
        onSelectHolder={selectChartHolder}
        onLinkReporting={linkReportingFromChart}
        onLinkHolderReporting={linkHolderReportingFromChart}
        onShowWholeOrganization={() => updateSelection({ type: "org" })}
        onNewPosition={() =>
          openNewPosition(
            selectedPosition?.departmentId ?? selectedDepartment?.id,
          )
        }
        onPrintChart={printOrganizationChart}
        printIncludeBoardMembers={printIncludeBoardMembers}
        onPrintIncludeBoardMembersChange={setPrintIncludeBoardMembers}
      />

      <OrganizationPositionActionsDialog
        open={positionActionsOpen}
        onOpenChange={setPositionActionsOpen}
        canManage={canManage}
        selectedPosition={
          selectedPosition
            ? {
                id: selectedPosition.id,
                title: selectedPosition.title,
                updatedAt: selectedPosition.updatedAt,
                reportsToPositionId: selectedPosition.reportsToPositionId,
                departmentName: selectedPosition.departmentName,
                chartGroup: selectedChartPosition?.chartGroup ?? null,
              }
            : null
        }
        selectedChartPosition={selectedChartPosition}
        selectedHolder={selectedHolder}
        availableManagers={availableManagers}
        positionDefaultReportsToTitle={positionDefaultReportsToTitle}
        leaveRoutingPreview={leaveRoutingPreview}
        onSelectAssignment={(assignmentId) =>
          setSelectedAssignmentId(assignmentId)
        }
        onSaveReporting={savePositionReporting}
        onAssignEmployee={() => {
          if (selectedPosition) {
            setAssignDialogOpen(true);
          }
        }}
        onNewPosition={() =>
          openNewPosition(
            selectedPosition?.departmentId ?? selectedDepartment?.id,
          )
        }
        onDeletedPosition={() => {
          setPositionActionsOpen(false);
          updateSelection({ type: "org" });
        }}
      />
    </PageShell>
  );
}
