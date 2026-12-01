"use client";

import Link from "next/link";
import { Plus, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DeletePositionButton } from "@/src/modules/hr/components/delete-position-button";
import { InlineAssignmentReportingForm } from "@/src/modules/hr/components/inline-assignment-reporting-form";
import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import type { LeaveRoutingPreview } from "@/src/modules/hr/lib/leave-routing-preview";
import {
  isGovernanceChartGroup,
  isGovernanceChartUnitId,
} from "@/src/modules/hr/lib/position-chart-group";

type ManagerOption = {
  id: string;
  title: string;
  code: string | null;
  departmentName: string;
  holderNames: string[];
};

type Holder = OrganizationChartPosition["holders"][number];

export type OrganizationPositionActionsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
  selectedPosition: {
    id: string;
    title: string;
    updatedAt: string;
    reportsToPositionId: string | null;
    departmentName: string;
    chartGroup?: "GOVERNANCE" | null;
  } | null;
  selectedChartPosition: OrganizationChartPosition | null;
  selectedHolder?: Holder | null;
  availableManagers: ManagerOption[];
  positionDefaultReportsToTitle?: string | null;
  leaveRoutingPreview?: LeaveRoutingPreview | null;
  onSelectAssignment?: (assignmentId: string | null) => void;
  onSaveReporting: (formData: FormData) => void | Promise<void>;
  onAssignEmployee: () => void;
  onNewPosition: () => void;
  onDeletedPosition?: () => void;
  reportingPending?: boolean;
};

/**
 * Focused frost dialog for chart position actions (reports-to, assign, create, delete).
 */
export function OrganizationPositionActionsDialog({
  open,
  onOpenChange,
  canManage,
  selectedPosition,
  selectedChartPosition,
  selectedHolder = null,
  availableManagers,
  positionDefaultReportsToTitle = null,
  leaveRoutingPreview = null,
  onSelectAssignment,
  onSaveReporting,
  onAssignEmployee,
  onNewPosition,
  onDeletedPosition,
  reportingPending = false,
}: OrganizationPositionActionsDialogProps) {
  const canDeleteSelected =
    selectedPosition &&
    canManage &&
    !isGovernanceChartUnitId(selectedPosition.id) &&
    !isGovernanceChartGroup(selectedPosition.chartGroup ?? null);

  const holdersLabel = selectedChartPosition
    ? selectedChartPosition.holders.length === 0
      ? "Vacant"
      : selectedChartPosition.holders
          .map((holder) =>
            holder.isActing
              ? `${holder.employeeName} (acting)`
              : holder.employeeName,
          )
          .join(", ")
    : null;

  const showLeaveSummary =
    leaveRoutingPreview &&
    selectedPosition &&
    leaveRoutingPreview.subjectKey === `position:${selectedPosition.id}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="z-[60] gap-5 p-6 sm:max-w-lg"
        showCloseButton
      >
        <DialogHeader>
          <DialogTitle>
            {selectedPosition ? selectedPosition.title : "Position actions"}
          </DialogTitle>
          <DialogDescription>
            {selectedPosition
              ? `${selectedPosition.departmentName}${holdersLabel ? ` · ${holdersLabel}` : ""}`
              : "Select a position card on the chart to edit reporting or assign someone."}
          </DialogDescription>
        </DialogHeader>

        {!selectedPosition ? (
          <p className="text-sm text-muted-foreground">
            Click a position card to edit its reporting line or assign someone.
            Expand multi-holder seats to pick a person.
          </p>
        ) : null}

        {selectedPosition && canManage ? (
          <>
            <form action={onSaveReporting} className="space-y-3">
              <input
                type="hidden"
                name="positionId"
                value={selectedPosition.id}
              />
              <input
                type="hidden"
                name="updatedAt"
                value={selectedPosition.updatedAt}
              />
              <div>
                <label
                  htmlFor="position-actions-reports-to"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Position default reports to
                </label>
                <select
                  id="position-actions-reports-to"
                  name="reportsToPositionId"
                  defaultValue={selectedPosition.reportsToPositionId ?? ""}
                  key={`${selectedPosition.id}-${selectedPosition.updatedAt}-${selectedPosition.reportsToPositionId ?? "root"}`}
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
              </div>
              <Button type="submit" size="sm" disabled={reportingPending}>
                {reportingPending ? "Saving…" : "Save position reporting"}
              </Button>
            </form>

            {selectedChartPosition &&
            selectedChartPosition.holders.length > 0 ? (
              <div className="space-y-3 rounded-xl border border-border p-3">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Employee reporting
                </p>
                <p className="text-xs text-muted-foreground">
                  Shared seats (several people on one title) use per-employee
                  reports-to for leave routing and chart placement. Set each
                  person below, or drag their person node onto a manager on the
                  chart.
                </p>
                {selectedChartPosition.holders.length > 1 ? (
                  <div className="flex flex-wrap gap-2">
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
                            onSelectAssignment?.(holder.assignmentId)
                          }
                        >
                          {holder.preferredName ?? holder.employeeName}
                          {holder.reportsToPositionId ? " · override" : ""}
                        </Button>
                      );
                    })}
                  </div>
                ) : null}
                {selectedHolder ? (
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
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Select a person to set their reporting override.
                  </p>
                )}
              </div>
            ) : null}

            {showLeaveSummary ? (
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Leave routing
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {leaveRoutingPreview.appliesLabel}
                </p>
                {leaveRoutingPreview.holderSupervisors &&
                leaveRoutingPreview.holderSupervisors.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {leaveRoutingPreview.holderSupervisors
                      .slice(0, 3)
                      .map((holder) => (
                        <li key={holder.employeeId} className="text-xs">
                          <span className="font-medium">
                            {holder.employeeName}
                          </span>
                          <span className="text-muted-foreground">
                            {" "}
                            → {holder.supervisorLabel}
                          </span>
                        </li>
                      ))}
                  </ul>
                ) : null}
                <Link
                  href={`/people/structure?position=${selectedPosition.id}`}
                  className="mt-2 inline-block text-xs underline underline-offset-3 hover:text-foreground"
                  onClick={() => onOpenChange(false)}
                >
                  Open full leave routing preview
                </Link>
              </div>
            ) : selectedPosition ? (
              <p className="text-xs text-muted-foreground">
                Leave routing preview appears on the Organization page after
                this seat is selected.
              </p>
            ) : null}

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  onOpenChange(false);
                  onAssignEmployee();
                }}
              >
                <UserPlus />
                Assign employee
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  onOpenChange(false);
                  onNewPosition();
                }}
              >
                <Plus />
                Create missing position
              </Button>
              {canDeleteSelected ? (
                <DeletePositionButton
                  positionId={selectedPosition.id}
                  positionTitle={selectedPosition.title}
                  size="sm"
                  onDeleted={() => {
                    onDeletedPosition?.();
                    onOpenChange(false);
                  }}
                />
              ) : null}
            </div>
          </>
        ) : null}

        {selectedPosition && !canManage ? (
          <div className="space-y-3">
            <p className="text-sm">
              {selectedPosition.reportsToPositionId
                ? `Default reports to position is set (${positionDefaultReportsToTitle ?? "manager seat"}).`
                : "Top level — no reporting position."}
            </p>
            {holdersLabel ? (
              <p className="text-sm text-muted-foreground">
                Holders: {holdersLabel}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              You can browse the chart. Reporting edits require people.manage.
            </p>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
