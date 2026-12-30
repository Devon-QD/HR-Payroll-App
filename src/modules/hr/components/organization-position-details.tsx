"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, FileText, Pencil, Route, UserPlus, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DeletePositionButton } from "@/src/modules/hr/components/delete-position-button";
import { JobDescriptionFileLink, JobDescriptionUploadForm } from "@/src/modules/hr/components/job-description-files-panel";
import type { JobDescriptionFileView } from "@/src/modules/hr/data/get-position-job-description-files";
import { LeaveRoutingPreviewPanel } from "@/src/modules/hr/components/leave-routing-preview-panel";
import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import type { LeaveRoutingPreview } from "@/src/modules/hr/lib/leave-routing-preview";
import { getEligibleReportingManagers } from "@/src/modules/hr/lib/organization-chart-view";
import {
  buildApprovalPath,
  holderName,
  holderReportsToId,
  isBoardSeat,
  type ChartHolder,
  type CoverDirectory,
} from "@/src/modules/hr/lib/organization-cover";

type Positions = Map<string, OrganizationChartPosition>;

const SELECT = "h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm";

/** "Manager Finance · Joan Paulson-Wilson" or "… · Vacant". */
function seatLabel(position: OrganizationChartPosition | undefined): string {
  if (!position) return "Unknown position";
  const names = position.holders.map(holderName);
  return `${position.title} · ${names.length ? names.join(", ") : "Vacant"}`;
}

function Section({
  title,
  icon: Icon,
  hint,
  children,
  testId,
}: {
  title: string;
  icon: typeof Users;
  hint?: string;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <section className="space-y-3 border-t border-border pt-4" data-testid={testId}>
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-heading">
          <Icon className="size-4 text-muted-foreground" aria-hidden />
          {title}
        </h3>
        {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** The position's usual line (everyone in it follows this unless set per person). The effect is shown before it is saved. */
function PositionLineForm({ position, positions, onReview }: { position: OrganizationChartPosition; positions: Positions; onReview: (managerId: string | null) => void }) {
  const saved = position.reportsToPositionId ?? "";
  const [value, setValue] = useState(saved);
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <select aria-label={`${position.title} reports to`} className={SELECT} value={value} onChange={(event) => setValue(event.target.value)}>
        <option value="">Nobody (top of the organisation)</option>
        {getEligibleReportingManagers(position.id, positions).map((option) => (
          <option key={option.id} value={option.id}>
            {seatLabel(option)}
          </option>
        ))}
      </select>
      {value !== saved ? (
        <Button type="button" size="sm" className="shrink-0" onClick={() => onReview(value || null)}>
          Review
        </Button>
      ) : null}
    </div>
  );
}

function HolderRow({
  position,
  holder,
  positions,
  directory,
  governed,
  onOpenPath,
}: {
  position: OrganizationChartPosition;
  holder: ChartHolder;
  positions: Positions;
  directory: CoverDirectory;
  governed: boolean;
  onOpenPath: () => void;
}) {
  const different = Boolean(holder.reportsToPositionId && holder.reportsToPositionId !== position.reportsToPositionId);
  const path = buildApprovalPath({ position, holder, positions, directory });
  return (
    <li className="rounded-lg border border-border p-3" data-testid="org-holder-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Link href={`/people/employees/${holder.employeeId}`} className="text-sm font-medium text-heading hover:underline">
            {holderName(holder)}
          </Link>
          {holder.isActing ? <Badge variant="secondary">Acting</Badge> : null}
          {different ? <Badge variant="info">Own reporting line</Badge> : null}
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onOpenPath}>
          <Route />
          Reports to and cover
        </Button>
      </div>
      {governed ? null : <ol className="mt-2 flex flex-wrap items-center gap-1 text-xs text-muted-foreground" aria-label="Leave goes to">
        {path.map((step, index) => (
          <li key={`${step.kind}-${index}`} className="flex items-center gap-1">
            {index > 0 ? <span aria-hidden>→</span> : null}
            <span className={cn(step.kind === "approver" && "font-medium text-heading", step.away && "text-warning-ink")}>
              {step.name}
              {step.kind === "backup" ? " (if away)" : ""}
            </span>
          </li>
        ))}
      </ol>}
    </li>
  );
}

export type OrganizationPositionDetailsProps = {
  position: OrganizationChartPosition;
  positions: Positions;
  directory: CoverDirectory;
  canManage: boolean;
  leaveRoutingPreview: LeaveRoutingPreview | null;
  /** Current uploaded job description for this position, if any. */
  jobDescription?: JobDescriptionFileView | null;
  /** Leave runs on the published workflows, so the older steps are not shown. */
  governed: boolean;
  /** Classification, location and extra holders. */
  extras?: ReactNode;
  onReviewLine: (managerId: string | null) => void;
  onAssign: () => void;
  onEditPosition: () => void;
  onDeleted: () => void;
  onSelectPosition: (positionId: string) => void;
  onOpenPath: (assignmentId: string) => void;
};

/**
 * One position: its usual line, and each person in it with their own
 * reporting line and cover (opened in the Reports to and cover window).
 */
export function OrganizationPositionDetails({
  position,
  positions,
  directory,
  canManage,
  leaveRoutingPreview,
  jobDescription = null,
  governed,
  extras,
  onReviewLine,
  onAssign,
  onEditPosition,
  onDeleted,
  onSelectPosition,
  onOpenPath,
}: OrganizationPositionDetailsProps) {
  const governance = isBoardSeat(position);
  const usual = position.reportsToPositionId ? positions.get(position.reportsToPositionId) : undefined;
  // Positions with someone reporting here (by their own line or the position's).
  const reports = [...positions.values()].filter(
    (item) =>
      item.isActive &&
      (item.holders.length
        ? item.holders.some((holder) => holderReportsToId(item, holder) === position.id)
        : item.reportsToPositionId === position.id),
  );

  return (
    <div className="space-y-4" data-testid="org-position-details">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {position.departmentName}
          {position.code ? ` · ${position.code}` : ""}
          {" · "}
          {position.holders.length === 0
            ? "Vacant"
            : `${position.holders.length} ${position.holders.length === 1 ? "person" : "people"}`}
          {position.isActive ? "" : " · Inactive"}
        </p>
        {canManage && !governance ? (
          <div className="flex flex-wrap gap-2">
            {position.isActive ? (
              <Button type="button" size="sm" onClick={onAssign}>
                <UserPlus />
                Assign employee
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" onClick={onEditPosition}>
              <Pencil />
              Edit
            </Button>
            <DeletePositionButton positionId={position.id} positionTitle={position.title} size="sm" onDeleted={onDeleted} />
          </div>
        ) : null}
      </div>
      {position.description ? <p className="text-sm text-muted-foreground">{position.description}</p> : null}

      {governance ? (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
          Board seats are shown as one unit. They take no part in leave approvals.
        </p>
      ) : (
        <>
          <Section title="Job description" icon={FileText} testId="org-job-description">
            {jobDescription ? (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <JobDescriptionFileLink file={jobDescription} />
                <span className="text-xs text-muted-foreground">Version {jobDescription.versionNumber}</span>
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">None uploaded yet.</p>
            )}
            {canManage ? <JobDescriptionUploadForm key={position.id} positionId={position.id} compact /> : null}
            <Link href={`/people/structure/positions/${position.id}`} className="text-xs font-medium text-primary hover:underline">
              Earlier versions and the position page
            </Link>
          </Section>

          <Section
            title="Reports to"
            icon={ArrowRight}
            hint={
              position.holders.length > 1
                ? "The usual line for everyone in this position. Give one person a different line in their approval path."
                : "Who this position reports to."
            }
          >
            {canManage ? (
              <PositionLineForm key={`${position.id}-${position.reportsToPositionId ?? ""}`} position={position} positions={positions} onReview={onReviewLine} />
            ) : (
              <p className="text-sm">{usual ? seatLabel(usual) : "Nobody (top of the organisation)"}</p>
            )}
          </Section>

          {position.holders.length ? (
            <Section
              title={position.holders.length > 1 ? "People in this position" : "Person in this position"}
              icon={Users}
              hint="Each person has their own approval path: who approves their leave, and who takes over while that person is away."
              testId="org-holders"
            >
              <ul className="space-y-2">
                {position.holders.map((holder) => (
                  <HolderRow
                    key={holder.assignmentId}
                    position={position}
                    holder={holder}
                    positions={positions}
                    directory={directory}
                    governed={governed}
                    onOpenPath={() => onOpenPath(holder.assignmentId)}
                  />
                ))}
              </ul>
            </Section>
          ) : null}

          {reports.length ? (
            <Section title="Reporting here" icon={Users}>
              <ul className="flex flex-wrap gap-1.5">
                {reports.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectPosition(item.id)}
                      className="rounded-md border border-border px-2 py-1 text-left text-xs hover:bg-muted/60"
                    >
                      <span className="font-medium text-heading">{item.title}</span>
                      <span className="block text-muted-foreground">
                        {item.holders
                          .filter((holder) => holderReportsToId(item, holder) === position.id)
                          .map(holderName)
                          .join(", ") || "Vacant"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {extras}

          {!governed && leaveRoutingPreview && leaveRoutingPreview.subjectKey === `position:${position.id}` ? (
            <details className="border-t border-border pt-4">
              <summary className="cursor-pointer text-sm font-semibold text-heading">Leave approval steps</summary>
              <LeaveRoutingPreviewPanel preview={leaveRoutingPreview} title="Steps for this position" className="mt-3" />
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}
