"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarRange, Pencil, ShieldCheck, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import {
  addCoverHandover,
  endCoverHandover,
  saveManagerCover,
  type CoverFormState,
} from "@/src/modules/hr/actions/manage-manager-cover";
import {
  updateAssignmentReporting,
  type AssignmentReportingFormState,
} from "@/src/modules/hr/actions/update-assignment-reporting";
import {
  updatePositionReporting,
  type PositionReportingFormState,
} from "@/src/modules/hr/actions/update-position-reporting";
import { DeletePositionButton } from "@/src/modules/hr/components/delete-position-button";
import { LeaveRoutingPreviewPanel } from "@/src/modules/hr/components/leave-routing-preview-panel";
import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import type { LeaveRoutingPreview } from "@/src/modules/hr/lib/leave-routing-preview";
import { getEligibleReportingManagers } from "@/src/modules/hr/lib/organization-chart-view";
import {
  buildCoverRoute,
  coverCandidates,
  coverFor,
  handoversFor,
  managerPositionIds,
  personName,
  type CoverDirectory,
} from "@/src/modules/hr/lib/organization-cover";
import { isGovernanceChartGroup } from "@/src/modules/hr/lib/position-chart-group";

type Holder = OrganizationChartPosition["holders"][number];
type Positions = Map<string, OrganizationChartPosition>;

const SELECT =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm disabled:opacity-60";
const DATE = "h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm";

function holderName(holder: Holder): string {
  return holder.preferredName ?? holder.employeeName;
}

/** "Operations Manager · Avery Lee" or "… · Vacant". */
function seatLabel(position: OrganizationChartPosition | undefined): string {
  if (!position) return "Unknown position";
  const names = position.holders.map(holderName);
  return `${position.title} · ${names.length ? names.join(", ") : "Vacant"}`;
}

type ActionState = { status: string; message: string };

function useToastAction<S extends ActionState>(
  action: (state: Awaited<S>, formData: FormData) => Promise<S>,
  initial: Awaited<S>,
) {
  const router = useRouter();
  const [state, run, pending] = useActionState<S, FormData>(action, initial);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error" || state.status === "conflict") {
      toast.error(state.message);
    }
  }, [state, router]);
  return [run, pending] as const;
}

const IDLE = { status: "idle" as const, message: "" };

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
function PositionLineForm({
  position,
  positions,
}: {
  position: OrganizationChartPosition;
  positions: Positions;
}) {
  const [run, pending] = useToastAction<PositionReportingFormState>(updatePositionReporting, IDLE);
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

/** One holder's own line: the usual line, or someone different. */
function HolderLineForm({
  position,
  holder,
  positions,
  canManage,
}: {
  position: OrganizationChartPosition;
  holder: Holder;
  positions: Positions;
  canManage: boolean;
}) {
  const [run, pending] = useToastAction<AssignmentReportingFormState>(updateAssignmentReporting, IDLE);
  const [value, setValue] = useState(holder.reportsToPositionId ?? "");
  const usual = position.reportsToPositionId ? positions.get(position.reportsToPositionId) : undefined;
  const options = getEligibleReportingManagers(position.id, positions);
  const changed = value !== (holder.reportsToPositionId ?? "");
  const different = Boolean(holder.reportsToPositionId && holder.reportsToPositionId !== position.reportsToPositionId);

  return (
    <li className="rounded-lg border border-border p-3" data-testid="org-holder-row">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Link href={`/people/employees/${holder.employeeId}`} className="text-sm font-medium text-heading hover:underline">
          {holderName(holder)}
        </Link>
        {holder.isActing ? <Badge variant="secondary">Acting</Badge> : null}
        {different ? <Badge variant="info">Different from usual</Badge> : null}
      </div>
      {canManage ? (
        <form action={run} className="flex flex-col gap-2 sm:flex-row" key={`${holder.assignmentId}-${holder.reportsToPositionId ?? ""}`}>
          <input type="hidden" name="assignmentId" value={holder.assignmentId} />
          <select
            name="reportsToPositionId"
            aria-label={`${holderName(holder)} reports to`}
            className={SELECT}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          >
            <option value="">Usual line{usual ? ` (${seatLabel(usual)})` : " (nobody set)"}</option>
            {options
              .filter((option) => option.id !== position.reportsToPositionId)
              .map((option) => (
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
      ) : (
        <p className="text-sm text-muted-foreground">
          Reports to{" "}
          {seatLabel(
            positions.get(holder.reportsToPositionId ?? position.reportsToPositionId ?? "") ?? undefined,
          )}
        </p>
      )}
    </li>
  );
}

function CoverForm({
  fromUserId,
  managerName,
  directory,
}: {
  fromUserId: string;
  managerName: string;
  directory: CoverDirectory;
}) {
  const [run, pending] = useToastAction<CoverFormState>(saveManagerCover, IDLE);
  const current = coverFor(directory, fromUserId)?.toUserId ?? "";
  const [value, setValue] = useState(current);
  const people = coverCandidates(directory, fromUserId);
  return (
    <form action={run} className="flex flex-col gap-2 sm:flex-row" key={`${fromUserId}-${current}`}>
      <input type="hidden" name="fromUserId" value={fromUserId} />
      <select
        name="toUserId"
        aria-label={`Next in line when ${managerName} is away`}
        className={SELECT}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      >
        <option value="">Not set (goes to the next person up)</option>
        {people.map((person) => (
          <option key={person.userId} value={person.userId}>
            {person.name}
            {person.positionTitle ? ` · ${person.positionTitle}` : ""}
          </option>
        ))}
      </select>
      {value !== current ? (
        <Button type="submit" size="sm" disabled={pending} className="shrink-0">
          {pending ? "Saving…" : value ? "Save" : "Remove"}
        </Button>
      ) : null}
    </form>
  );
}

function EndHandoverButton({ id, label }: { id: string; label: string }) {
  const [run, pending] = useToastAction<CoverFormState>(endCoverHandover, IDLE);
  return (
    <form action={run}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="ghost" disabled={pending} aria-label={`End hand-over to ${label}`}>
        {pending ? "Ending…" : "End"}
      </Button>
    </form>
  );
}

function HandoverForm({
  fromUserId,
  directory,
  onDone,
}: {
  fromUserId: string;
  directory: CoverDirectory;
  onDone: () => void;
}) {
  const router = useRouter();
  const [state, run, pending] = useActionState(addCoverHandover, IDLE as CoverFormState);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
      onDoneRef.current();
    } else if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state, router]);
  return (
    <form action={run} className="grid gap-2 rounded-lg border border-dashed border-border p-3 sm:grid-cols-2">
      <input type="hidden" name="fromUserId" value={fromUserId} />
      <label className="text-xs text-muted-foreground">
        First day
        <input type="date" name="startsOn" required min={directory.today} defaultValue={directory.today} className={cn(DATE, "mt-1")} />
      </label>
      <label className="text-xs text-muted-foreground">
        Last day
        <input type="date" name="endsOn" required min={directory.today} className={cn(DATE, "mt-1")} />
      </label>
      <label className="text-xs text-muted-foreground sm:col-span-2">
        Hand over to
        <select name="toUserId" required className={cn(SELECT, "mt-1")} defaultValue="">
          <option value="" disabled>
            Choose someone
          </option>
          {coverCandidates(directory, fromUserId).map((person) => (
            <option key={person.userId} value={person.userId}>
              {person.name}
              {person.positionTitle ? ` · ${person.positionTitle}` : ""}
            </option>
          ))}
        </select>
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Adding…" : "Add hand-over"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ManagerCover({
  position,
  holder,
  positions,
  directory,
  canManage,
}: {
  position: OrganizationChartPosition;
  holder: Holder;
  positions: Positions;
  directory: CoverDirectory;
  canManage: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const name = holderName(holder);
  const firstName = name.split(" ")[0] ?? name;
  const userId = directory.userIdByEmployeeId[holder.employeeId] ?? null;
  const route = buildCoverRoute({ positionId: position.id, holder, positions, directory });
  const handovers = userId ? handoversFor(directory, userId) : [];
  const cover = userId ? coverFor(directory, userId) : null;

  return (
    <div className="space-y-3 rounded-lg border border-border p-3" data-testid="org-cover">
      <p className="text-sm font-medium text-heading">When {firstName} is away</p>
      {!userId ? (
        <p className="text-xs text-muted-foreground">
          {name} has no user account, so leave for their team goes straight to the next person up.
        </p>
      ) : canManage ? (
        <CoverForm fromUserId={userId} managerName={name} directory={directory} />
      ) : (
        <p className="text-sm">{cover ? personName(directory, cover.toUserId) : "Not set: goes to the next person up"}</p>
      )}

      {userId && (handovers.length || canManage) ? (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <CalendarRange className="size-3.5" aria-hidden />
            Hand-overs for set dates
          </p>
          {handovers.length ? (
            <ul className="space-y-1">
              {handovers.map((row) => {
                const who = personName(directory, row.toUserId);
                return (
                  <li key={row.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2.5 py-1 text-sm">
                    <span className="min-w-0">
                      {who}
                      <span className="text-muted-foreground">
                        {" · "}
                        {formatDisplayDate(row.startsOn)}
                        {row.endsOn ? ` – ${formatDisplayDate(row.endsOn)}` : ""}
                      </span>
                    </span>
                    {canManage ? <EndHandoverButton id={row.id} label={who} /> : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {canManage ? (
            adding ? (
              <HandoverForm fromUserId={userId} directory={directory} onDone={() => setAdding(false)} />
            ) : (
              <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
                Hand over for set dates
              </Button>
            )
          ) : null}
        </div>
      ) : null}

      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">Leave from {firstName}&apos;s team goes to</p>
        <ol className="flex flex-wrap items-center gap-1.5 text-xs" data-testid="org-cover-route">
          {route.map((step, index) => (
            <li key={`${step.name}-${index}`} className="flex items-center gap-1.5">
              {index > 0 ? <ArrowRight className="size-3 text-muted-foreground" aria-hidden /> : null}
              <span
                className={cn(
                  "rounded-md border px-2 py-0.5",
                  step.away ? "border-warning/40 bg-warning/10" : "border-border bg-card",
                )}
                title={step.role}
              >
                <span className="font-medium text-heading">{step.name}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {step.role}
                  {step.away ? " · away today" : ""}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export type OrganizationPositionDetailsProps = {
  position: OrganizationChartPosition;
  positions: Positions;
  directory: CoverDirectory;
  canManage: boolean;
  leaveRoutingPreview: LeaveRoutingPreview | null;
  onAssign: () => void;
  onEditPosition: () => void;
  onDeleted: () => void;
  onSelectPosition: (positionId: string) => void;
};

/**
 * Everything about one position in one place: its usual line, each person's
 * own line, and who covers its holders when they are away.
 */
export function OrganizationPositionDetails({
  position,
  positions,
  directory,
  canManage,
  leaveRoutingPreview,
  onAssign,
  onEditPosition,
  onDeleted,
  onSelectPosition,
}: OrganizationPositionDetailsProps) {
  const governance = isGovernanceChartGroup(position.chartGroup) || Boolean(position.isChartUnit);
  const isManager = managerPositionIds(positions).has(position.id);
  const usual = position.reportsToPositionId ? positions.get(position.reportsToPositionId) : undefined;
  const reports = [...positions.values()].filter(
    (item) =>
      item.isActive &&
      (item.reportsToPositionId === position.id ||
        item.holders.some((holder) => holder.reportsToPositionId === position.id)),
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
          <Section
            title="Reports to"
            icon={ArrowRight}
            hint={
              position.holders.length > 1
                ? "The usual line for everyone in this position. Change it for one person below."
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
              hint={
                position.holders.length > 1
                  ? "Each person can report to someone different. Leave approvals follow what is set here."
                  : undefined
              }
              testId="org-holders"
            >
              <ul className="space-y-2">
                {position.holders.map((holder) => (
                  <HolderLineForm
                    key={holder.assignmentId}
                    position={position}
                    holder={holder}
                    positions={positions}
                    canManage={canManage}
                  />
                ))}
              </ul>
            </Section>
          ) : null}

          {isManager && position.holders.length ? (
            <Section
              title="Next in line"
              icon={ShieldCheck}
              hint="Who approves leave for this person's team while they are away (on approved leave or marked On leave). Set once here; it applies to everyone who reports to them."
              testId="org-cover-section"
            >
              <div className="space-y-2">
                {position.holders.map((holder) => (
                  <ManagerCover
                    key={holder.assignmentId}
                    position={position}
                    holder={holder}
                    positions={positions}
                    directory={directory}
                    canManage={canManage}
                  />
                ))}
              </div>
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
                        {item.reportsToPositionId === position.id
                          ? item.holders.map(holderName).join(", ") || "Vacant"
                          : item.holders
                              .filter((holder) => holder.reportsToPositionId === position.id)
                              .map(holderName)
                              .join(", ")}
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
