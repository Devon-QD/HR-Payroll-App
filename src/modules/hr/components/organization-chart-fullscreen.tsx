"use client";

import { useEffect } from "react";
import { Maximize2, Minimize2, Plus, UserPlus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { OrganizationVisualChart } from "@/src/modules/hr/components/organization-visual-chart";
import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import type { OrganizationDiagramView } from "@/src/modules/hr/lib/organization-chart-view";

type ManagerOption = {
  id: string;
  title: string;
  code: string | null;
  departmentName: string;
  holderNames: string[];
};

type OrganizationChartFullscreenProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  diagramView: OrganizationDiagramView;
  highlightedPositionId: string | null;
  canManage: boolean;
  selectedPosition: {
    id: string;
    title: string;
    updatedAt: string;
    reportsToPositionId: string | null;
    departmentName: string;
  } | null;
  selectedChartPosition: OrganizationChartPosition | null;
  availableManagers: ManagerOption[];
  onSelectPosition: (positionId: string) => void;
  onLinkReporting: (input: {
    positionId: string;
    reportsToPositionId: string;
  }) => void;
  onShowWholeOrganization: () => void;
  onSaveReporting: (formData: FormData) => void | Promise<void>;
  onAssignEmployee: () => void;
  onNewPosition: () => void;
  reportingPending?: boolean;
};

/**
 * Full-viewport chart workspace for drag-linking and manual reports-to overrides.
 */
export function OrganizationChartFullscreen({
  open,
  onOpenChange,
  title,
  description,
  diagramView,
  highlightedPositionId,
  canManage,
  selectedPosition,
  selectedChartPosition,
  availableManagers,
  onSelectPosition,
  onLinkReporting,
  onShowWholeOrganization,
  onSaveReporting,
  onAssignEmployee,
  onNewPosition,
  reportingPending = false,
}: OrganizationChartFullscreenProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onOpenChange(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onOpenChange]);

  if (!open) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Organization chart fullscreen"
      className="fixed inset-0 z-50 flex flex-col bg-background"
    >
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-wide uppercase">
            {title}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Drag a card onto its manager to connect reporting lines, or use the
            side panel to assign / override manually.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onShowWholeOrganization}
          >
            Whole organization
          </Button>
          {canManage ? (
            <Button type="button" size="sm" variant="outline" onClick={onNewPosition}>
              <Plus />
              New position
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            <Minimize2 />
            Exit fullscreen
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Close fullscreen chart"
            onClick={() => onOpenChange(false)}
          >
            <X />
          </Button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-h-0 overflow-hidden p-3">
          <OrganizationVisualChart
            roots={diagramView.roots}
            highlightedPositionId={highlightedPositionId}
            canEditReporting={canManage}
            onSelectPosition={onSelectPosition}
            onLinkReporting={onLinkReporting}
            viewportClassName="h-full min-h-[70dvh] max-h-[calc(100dvh-7rem)]"
          />
        </div>

        <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto border-t border-border p-4 lg:border-t-0 lg:border-l">
          <div>
            <p className="text-sm font-semibold tracking-wide uppercase">
              Selected position
            </p>
            {selectedPosition ? (
              <div className="mt-2 space-y-1">
                <p className="text-sm font-medium">{selectedPosition.title}</p>
                <p className="text-xs text-muted-foreground">
                  {selectedPosition.departmentName}
                </p>
                {selectedChartPosition ? (
                  <p className="text-xs text-muted-foreground">
                    {selectedChartPosition.holders.length === 0
                      ? "Vacant"
                      : selectedChartPosition.holders
                          .map((holder) =>
                            holder.isActing
                              ? `${holder.employeeName} (acting)`
                              : holder.employeeName,
                          )
                          .join(", ")}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                Click a position card to edit its reporting line or assign
                someone.
              </p>
            )}
          </div>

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
                    htmlFor="fullscreen-reports-to"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Reports to (manual override)
                  </label>
                  <select
                    id="fullscreen-reports-to"
                    name="reportsToPositionId"
                    defaultValue={selectedPosition.reportsToPositionId ?? ""}
                    key={`${selectedPosition.id}-${selectedPosition.updatedAt}-${selectedPosition.reportsToPositionId ?? "root"}`}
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
                </div>
                <Button type="submit" size="sm" disabled={reportingPending}>
                  {reportingPending ? "Saving…" : "Save reporting line"}
                </Button>
              </form>

              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onAssignEmployee}
                >
                  <UserPlus />
                  Assign employee
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onNewPosition}
                >
                  <Plus />
                  Create missing position
                </Button>
              </div>
            </>
          ) : null}

          {!canManage ? (
            <p className="text-xs text-muted-foreground">
              You can browse the chart. Reporting edits require people.manage.
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

export function OrganizationChartFullscreenTrigger({
  onClick,
}: {
  onClick: () => void;
}) {
  return (
    <Button type="button" size="sm" variant="outline" onClick={onClick}>
      <Maximize2 />
      Open fullscreen
    </Button>
  );
}
