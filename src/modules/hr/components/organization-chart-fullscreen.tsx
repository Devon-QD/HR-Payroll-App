"use client";

import { HelpHint } from "@/src/components/ui/help-hint";
import { useEffect } from "react";
import { Maximize2, Minimize2, Plus, Printer, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { OrganizationVisualChart } from "@/src/modules/hr/components/organization-visual-chart";
import type { OrganizationDiagramView } from "@/src/modules/hr/lib/organization-chart-view";
import type { CoverDirectory } from "@/src/modules/hr/lib/organization-cover";

type OrganizationChartFullscreenProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  diagramView: OrganizationDiagramView;
  highlightedPositionId: string | null;
  highlightedAssignmentId?: string | null;
  canManage: boolean;
  coverDirectory?: CoverDirectory;
  /** When true, Escape closes the details panel first (not fullscreen). */
  positionActionsOpen?: boolean;
  onSelectPosition: (positionId: string) => void;
  onSelectHolder?: (input: {
    positionId: string;
    assignmentId: string;
  }) => void;
  onLinkReporting: (input: {
    positionId: string;
    reportsToPositionId: string;
  }) => void;
  onLinkHolderReporting?: (input: {
    assignmentId: string;
    seatPositionId: string;
    reportsToPositionId: string;
  }) => void;
  onShowWholeOrganization: () => void;
  onNewPosition: () => void;
  onPrintChart?: () => void;
  printIncludeBoardMembers?: boolean;
  onPrintIncludeBoardMembersChange?: (include: boolean) => void;
};

/**
 * Full-viewport chart workspace for drag-linking reporting lines.
 * Clicking a box opens the parent's position details panel.
 */
export function OrganizationChartFullscreen({
  open,
  onOpenChange,
  title,
  description,
  diagramView,
  highlightedPositionId,
  highlightedAssignmentId = null,
  canManage,
  coverDirectory,
  positionActionsOpen = false,
  onSelectPosition,
  onSelectHolder,
  onLinkReporting,
  onLinkHolderReporting,
  onShowWholeOrganization,
  onNewPosition,
  onPrintChart,
  printIncludeBoardMembers = true,
  onPrintIncludeBoardMembersChange,
}: OrganizationChartFullscreenProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !positionActionsOpen) {
        onOpenChange(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onOpenChange, positionActionsOpen]);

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
      <header className="org-chart-print-hide flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="text-[0.9375rem] font-semibold text-heading">
            {title}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
          <HelpHint label="Editing reporting lines" className="mt-1">
            Drag a position onto its manager to change who it reports to. Drag
            one person onto a manager when they report to someone different
            from the rest of their position.
          </HelpHint>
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
          {onPrintChart ? (
            <>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="size-3.5 accent-foreground"
                  checked={printIncludeBoardMembers}
                  onChange={(event) =>
                    onPrintIncludeBoardMembersChange?.(event.target.checked)
                  }
                />
                Print Board seats as shown
              </label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onPrintChart}
              >
                <Printer />
                Print chart
              </Button>
            </>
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

      <div className="org-chart-print-root min-h-0 flex-1 overflow-hidden p-3">
        <div className="org-chart-print-fit space-y-2">
          <p className="org-chart-print-only mb-2 hidden text-sm font-semibold tracking-wide uppercase">
            {title}
          </p>
          <OrganizationVisualChart
            roots={diagramView.roots}
            highlightedPositionId={highlightedPositionId}
            highlightedAssignmentId={highlightedAssignmentId}
            canEditReporting={canManage}
            coverDirectory={coverDirectory}
            onSelectPosition={onSelectPosition}
            onSelectHolder={onSelectHolder}
            onLinkReporting={onLinkReporting}
            onLinkHolderReporting={onLinkHolderReporting}
            viewportClassName="org-chart-print-viewport h-full min-h-[70dvh] max-h-[calc(100dvh-7rem)]"
          />
        </div>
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
