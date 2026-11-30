"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useState } from "react";
import {
  BriefcaseBusiness,
  Building2,
  Network,
  Pencil,
  Plus,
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
  updatePositionReporting,
  type PositionReportingFormState,
} from "@/src/modules/hr/actions/update-position-reporting";
import { AttachEmployeeToPositionDialog } from "@/src/modules/hr/components/attach-employee-to-position-dialog";
import { DeleteDepartmentButton } from "@/src/modules/hr/components/delete-department-button";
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
import { OrganizationVisualChart } from "@/src/modules/hr/components/organization-visual-chart";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import type { OrganizationChartData } from "@/src/modules/hr/data/get-organization-chart";
import type { DepartmentRecord } from "@/src/modules/hr/data/get-people-structure";
import type { LeaveRoutingPreview } from "@/src/modules/hr/lib/leave-routing-preview";
import type { OrganizationHierarchyHealth } from "@/src/modules/hr/lib/organization-hierarchy-health";
import {
  buildOrganizationDiagramView,
  flattenOrganizationPositions,
  getEligibleReportingManagers,
  type OrganizationSelection,
} from "@/src/modules/hr/lib/organization-chart-view";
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
  hierarchyHealth: OrganizationHierarchyHealth;
  leaveRoutingPreview?: LeaveRoutingPreview | null;
};

const reportingInitialState: PositionReportingFormState = {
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
          className="mt-2 flex h-10 w-full border border-input bg-transparent px-3 text-sm"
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
          className="border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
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
  function updateSelection(nextSelection: OrganizationSelection) {
    setSelection(nextSelection);
    setAssignDialogOpen(false);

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

  let selectedPosition:
    | (typeof departments)[number]["positions"][number] & {
        departmentId: string;
        departmentName: string;
      }
    | undefined;

  if (selection.type === "position") {
    for (const department of departments) {
      const position = department.positions.find(
        (item) => item.id === selection.positionId,
      );

      if (position) {
        selectedPosition = {
          ...position,
          departmentId: department.id,
          departmentName: department.name,
        };
        break;
      }
    }
  }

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

  const selectedChartPosition = selectedPosition
    ? (chartPositionById.get(selectedPosition.id) ?? null)
    : null;

  const availableManagers = useMemo(() => {
    if (!selectedPosition) {
      return [];
    }

    return getEligibleReportingManagers(
      selectedPosition.id,
      chartPositionById,
    ).map((manager) => ({
      id: manager.id,
      title: manager.title,
      code: manager.code,
      departmentName: manager.departmentName,
      holderNames: manager.holders.map((holder) => holder.employeeName),
    }));
  }, [selectedPosition, chartPositionById]);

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
          <div className="border border-dashed border-border p-4 text-sm text-muted-foreground">
            Select a position to preview leave routing (acting holders and
            escalation included).
          </div>
        )}
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              {diagramView.title}
            </h2>
            <p className="text-xs text-muted-foreground">
              {diagramView.description}
            </p>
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
            <OrganizationChartFullscreenTrigger
              onClick={() => {
                updateSelection({ type: "org" });
                setChartFullscreenOpen(true);
              }}
            />
          </div>
        </div>
        <OrganizationVisualChart
          roots={diagramView.roots}
          highlightedPositionId={
            selection.type === "position" &&
            selection.positionId !== GOVERNANCE_CHART_UNIT_ID
              ? selection.positionId
              : diagramView.highlightedPositionId
          }
          canEditReporting={canManage}
          onSelectPosition={(positionId) => {
            if (isGovernanceChartUnitId(positionId)) {
              updateSelection({ type: "org" });
              return;
            }
            updateSelection({ type: "position", positionId });
          }}
          onLinkReporting={linkReportingFromChart}
        />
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
            <section className="border border-border p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-semibold tracking-wide uppercase">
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
                <div className="mt-4 overflow-x-auto border border-border">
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
                                  ? "text-left text-warning-foreground dark:text-warning hover:underline"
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
                                  ? "text-left font-medium text-warning-foreground dark:text-warning hover:underline"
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
            <section className="border border-border p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-semibold tracking-wide uppercase">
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
                  <ul className="mt-2 divide-y divide-border border border-border">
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
                                  ? "text-sm font-medium text-warning-foreground dark:text-warning"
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
            <section className="border border-border p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-semibold tracking-wide uppercase">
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

              <div className="mt-5 border border-border p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Network className="size-4 text-muted-foreground" />
                  <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Reporting line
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
        title={fullscreenDiagramView.title}
        description={fullscreenDiagramView.description}
        diagramView={fullscreenDiagramView}
        highlightedPositionId={
          selection.type === "position" &&
          selection.positionId !== GOVERNANCE_CHART_UNIT_ID
            ? selection.positionId
            : null
        }
        canManage={canManage}
        selectedPosition={
          selectedPosition
            ? {
                id: selectedPosition.id,
                title: selectedPosition.title,
                updatedAt: selectedPosition.updatedAt,
                reportsToPositionId: selectedPosition.reportsToPositionId,
                departmentName: selectedPosition.departmentName,
              }
            : null
        }
        selectedChartPosition={selectedChartPosition}
        availableManagers={availableManagers}
        onSelectPosition={(positionId) => {
          if (isGovernanceChartUnitId(positionId)) {
            updateSelection({ type: "org" });
            return;
          }
          updateSelection({ type: "position", positionId });
        }}
        onLinkReporting={linkReportingFromChart}
        onShowWholeOrganization={() => updateSelection({ type: "org" })}
        onSaveReporting={async (formData) => {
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
        }}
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
      />
    </PageShell>
  );
}
