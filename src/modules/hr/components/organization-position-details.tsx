"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, FileText, Pencil, Route, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  updatePositionReporting,
  type PositionReportingFormState,
} from "@/src/modules/hr/actions/update-position-reporting";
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

/** The position's usual line (everyone in it follows this unless set per person). */
function PositionLineForm({ position, positions }: { position: OrganizationChartPosition; positions: Positions }) {
  const router = useRouter();
  const [state, run, pending] = useActionState<PositionReportingFormState, FormData>(updatePositionReporting, {
    status: "idle",
    message: "",
  });
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error" || state.status === "conflict") {
      toast.error(state.message);
    }
  }, [state, router]);
  const [value, setValue] = useState(position.reportsToPositionId ?? "");
  const options = getEligibleReportingManagers(position.id, positions);
  const changed = value !== (position.reportsToPositionId ?? "");
  return (
    <form action={run} className="flex flex-col gap-2 sm:flex-row" key={`${position.id}-${position.updatedAt}`}>
      <input type="hidden" name="positionId" value={position.id} />
      <input type="hidden" name="updatedAt" value={position.updatedAt} />
      <select
        name="reportsToPositionId"
        aria-label={`${position.title} reports to`}
        className={SELECT}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      >
        <option value="">Nobody (top of the organisation)</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {seatLabel(option)}
          </option>
        ))}
      </select>
      {changed ? (
        <Button type="submit" size="sm" disabled={pending} className="shrink-0">
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : null}
    </form>
  );
}

function HolderRow({
  position,
  holder,
  positions,
  directory,
  onOpenPath,
}: {
  position: OrganizationChartPosition;
  holder: ChartHolder;
  positions: Positions;
  directory: CoverDirectory;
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
          Approval path
        </Button>
      </div>
      <ol className="mt-2 flex flex-wrap items-center gap-1 text-xs text-muted-foreground" aria-label="Leave goes to">
        {path.map((step, index) => (
          <li key={`${step.kind}-${index}`} className="flex items-center gap-1">
            {index > 0 ? <span aria-hidden>→</span> : null}
            <span className={cn(step.kind === "approver" && "font-medium text-heading", step.away && "text-warning-ink")}>
              {step.name}
              {step.kind === "backup" ? " (if away)" : ""}
            </span>
          </li>
        ))}
      </ol>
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
  onAssign: () => void;
  onEditPosition: () => void;
  onDeleted: () => void;
  onSelectPosition: (positionId: string) => void;
  onOpenPath: (assignmentId: string) => void;
};

/**
 * One position: its usual line, and each person in it with their own
 * approval path (opened in the Approval path window).
 */
export function OrganizationPositionDetails({
  position,
  positions,
  directory,
  canManage,
  leaveRoutingPreview,
  jobDescription = null,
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
              <PositionLineForm key={position.id} position={position} positions={positions} />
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

          {leaveRoutingPreview && leaveRoutingPreview.subjectKey === `position:${position.id}` ? (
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
