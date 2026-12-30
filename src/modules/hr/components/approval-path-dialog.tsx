"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Modal } from "@/src/components/app/overlays/modal";
import { saveApprovalPath, type ApprovalPathFormState } from "@/src/modules/hr/actions/manage-approval-path";
import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import { getEligibleReportingManagers } from "@/src/modules/hr/lib/organization-chart-view";
import {
  approverFor,
  buildApprovalPath,
  coverCandidates,
  firstName,
  holderName,
  staffEntries,
  type ChartHolder,
  type CoverDirectory,
} from "@/src/modules/hr/lib/organization-cover";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

type Positions = Map<string, OrganizationChartPosition>;

const SELECT = "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm";
const IDLE: ApprovalPathFormState = { status: "idle", message: "" };

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

function seatLabel(position: OrganizationChartPosition | undefined): string {
  if (!position) return "Nobody";
  const names = position.holders.map(holderName);
  return `${names.length ? names.join(", ") : "Vacant"} · ${position.title}`;
}

function Rail({ last = false }: { last?: boolean }) {
  return last ? null : <span className="ml-[0.8125rem] block h-3 w-px bg-border" aria-hidden />;
}

function StepDot({ tone, children }: { tone: "muted" | "primary" | "success"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        tone === "muted" && "bg-muted text-muted-foreground",
        tone === "primary" && "bg-primary/12 text-primary",
        tone === "success" && "bg-success/12 text-success",
      )}
      aria-hidden
    >
      {children}
    </span>
  );
}

/**
 * One person's leave approval path: who approves, who takes over while that
 * person is away, then HR. Saved per person; optionally for the whole team.
 */
export function ApprovalPathDialog({
  open,
  onOpenChange,
  position,
  holder,
  positions,
  directory,
  canManage,
  governed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  position: OrganizationChartPosition;
  holder: ChartHolder;
  positions: Positions;
  directory: CoverDirectory;
  canManage: boolean;
  /** Leave runs on the published workflows: later steps depend on them. */
  governed: boolean;
}) {
  const router = useRouter();
  const name = holderName(holder);
  const savedLine = holder.reportsToPositionId && holder.reportsToPositionId !== position.reportsToPositionId ? holder.reportsToPositionId : "";
  const savedBackup = directory.backups[holder.employeeId] ?? "";
  const [changing, setChanging] = useState(false);
  const [line, setLine] = useState(savedLine);
  const [backup, setBackup] = useState(savedBackup);
  const [applyToTeam, setApplyToTeam] = useState(false);
  const [state, run, pending] = useKeepValuesFormAction(saveApprovalPath, IDLE, { resetOnSuccess: true });
  const closeRef = useRef(onOpenChange);
  useEffect(() => {
    closeRef.current = onOpenChange;
  });
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
      closeRef.current(false);
    } else if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state, router]);

  const previewLine = line || null;
  const approver = approverFor({ position, holder, positions, directory, reportsToPositionId: previewLine });
  const path = buildApprovalPath({ position, holder, positions, directory, reportsToPositionId: previewLine, backupUserId: backup || null });
  const lineOptions = getEligibleReportingManagers(position.id, positions).filter(
    (option) => option.id !== position.reportsToPositionId,
  );
  const usual = position.reportsToPositionId ? positions.get(position.reportsToPositionId) : undefined;
  const approverUserId = approver?.userId ?? null;
  const teamCount = approverUserId
    ? staffEntries(positions, directory).filter(
        (entry) => entry.approver?.userId === approverUserId && entry.holder.employeeId !== holder.employeeId,
      ).length
    : 0;
  const subjectUserId = directory.userIdByEmployeeId[holder.employeeId];
  const backupOptions = coverCandidates(directory, [subjectUserId, approver?.userId]);
  const approverFirst = approver ? firstName(approver.name) : null;
  const dirty = line !== savedLine || backup !== savedBackup || applyToTeam;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title={
        <span className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/12 text-sm font-semibold text-primary" aria-hidden>
            {initials(name)}
          </span>
          <span className="min-w-0">
            <span className="block">Reports to and cover</span>
            <span className="block text-sm font-normal text-muted-foreground">
              {name} · {position.title}
            </span>
          </span>
        </span>
      }
      footer={
        canManage ? (
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" form={`approval-path-${holder.assignmentId}`} disabled={pending || !dirty}>
              {pending ? "Saving…" : "Save path"}
            </Button>
          </>
        ) : null
      }
    >
      <form id={`approval-path-${holder.assignmentId}`} onSubmit={run} className="space-y-0" data-testid="approval-path">
        <input type="hidden" name="assignmentId" value={holder.assignmentId} />
        {line !== savedLine ? <input type="hidden" name="reportsToPositionId" value={line} /> : null}

        <div className="flex items-center gap-3">
          <StepDot tone="muted">
            <Send className="size-3.5" />
          </StepDot>
          <p className="text-sm font-medium text-heading">{firstName(name)} applies for leave</p>
        </div>
        <Rail />

        <div className="flex gap-3">
          <StepDot tone="primary">1</StepDot>
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-xs text-muted-foreground">{governed ? "Reports to" : "Approves"}</p>
            {changing && canManage ? (
              <select
                aria-label={`Who ${name} reports to`}
                className={SELECT}
                value={line}
                onChange={(event) => setLine(event.target.value)}
              >
                <option value="">Usual line ({seatLabel(usual)})</option>
                {lineOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {seatLabel(option)}
                  </option>
                ))}
              </select>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
                <span className="min-w-0 flex-1 text-sm">
                  <span className="font-medium text-heading">{approver ? approver.name : "HR"}</span>
                  <span className="text-muted-foreground">
                    {approver ? ` · ${approver.positionTitle}` : (governed ? " · nobody above them" : " · nobody above to approve")}
                  </span>
                </span>
                {canManage ? (
                  <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => setChanging(true)}>
                    Change
                  </button>
                ) : null}
              </div>
            )}
            {line ? <p className="mt-1 text-xs text-info">Different from the usual line for {position.title}.</p> : null}
          </div>
        </div>
        <Rail />

        {approver ? (
          <>
            <div className="flex gap-3">
              <StepDot tone="success">2</StepDot>
              <div className="min-w-0 flex-1">
                <label htmlFor={`backup-${holder.assignmentId}`} className="mb-1 block text-xs text-muted-foreground">
                  If {approverFirst} is away, goes to
                </label>
                {canManage ? (
                  <select
                    id={`backup-${holder.assignmentId}`}
                    name="backupUserId"
                    className={SELECT}
                    value={backup}
                    onChange={(event) => setBackup(event.target.value)}
                  >
                    <option value="">Not set (the next person up)</option>
                    {backupOptions.map((person) => (
                      <option key={person.userId} value={person.userId}>
                        {person.name}
                        {person.positionTitle ? ` · ${person.positionTitle}` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-sm">{path.find((step) => step.kind === "backup")?.name ?? "The next person up"}</p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">Away means approved leave covering today, or marked On leave.</p>
              </div>
            </div>
            <Rail />
          </>
        ) : null}

        <div className="flex items-center gap-3">
          <StepDot tone="muted">
            <ShieldCheck className="size-3.5" />
          </StepDot>
          <div>
            <p className="text-sm font-medium text-heading">{governed ? "Then the policy decides the rest" : "HR verifies"}</p>
            <p className="text-xs text-muted-foreground">{governed ? "Settings → Approvals says who acknowledges and who approves" : "Always the last step"}</p>
          </div>
        </div>

        {canManage && approver && teamCount > 0 && backup ? (
          <label className="mt-4 flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2.5 text-sm">
            <input
              type="checkbox"
              name="applyToTeam"
              className="size-4 accent-primary"
              checked={applyToTeam}
              onChange={(event) => setApplyToTeam(event.target.checked)}
            />
            Use the same backup for everyone who reports to {approverFirst} ({teamCount}{" "}
            {teamCount === 1 ? "other person" : "others"})
          </label>
        ) : null}

        {governed ? null : <div className="mt-4 border-t border-border pt-3">
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">In order</p>
          <ol className="flex flex-wrap items-center gap-1.5 text-xs" data-testid="approval-path-route">
            {path.map((step, index) => (
              <li key={`${step.kind}-${index}`} className="flex items-center gap-1.5">
                {index > 0 ? <span className="text-muted-foreground" aria-hidden>→</span> : null}
                <span
                  className={cn("rounded-md border px-2 py-0.5", step.away ? "border-warning/40 bg-warning/10" : "border-border")}
                  title={step.role}
                >
                  <span className="font-medium text-heading">{step.name}</span>
                  {step.away ? <span className="text-warning-ink"> · away today</span> : null}
                </span>
              </li>
            ))}
          </ol>
        </div>}
      </form>
    </Modal>
  );
}
