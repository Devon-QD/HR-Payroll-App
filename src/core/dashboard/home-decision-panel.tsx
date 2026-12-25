"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CheckCircle2, Clock, Paperclip } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { formatDisplayDate } from "@/src/lib/format";
import { DecisionForm } from "@/src/modules/governance/components/decision-forms";
import { loadHomeDecision, type HomeDecisionResult } from "@/src/core/dashboard/home-decision";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import { runItem, runSummary, type DecisionNote, type DecisionRun } from "@/src/core/dashboard/decision-run";
import { DuePill, ItemMark } from "@/src/core/dashboard/needs-you-item";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";
import { StockDecideForm } from "@/src/modules/inventory/components/stock-decide-form";
import { ProbationDecisionForm } from "@/src/modules/hr/components/probation-decision-form";
import { DecideForm } from "@/src/modules/hr/components/change-request-queue";
import { ChangeLines } from "@/src/modules/hr/components/my-details-changes";
import { OwnTaskActions } from "@/src/modules/hr/components/own-task-actions";
import { lifecycleTaskText } from "@/src/modules/hr/lib/lifecycle-task-text";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { ContractEndChoices } from "@/src/core/dashboard/contract-end-choices";

/**
 * Home's side panel: go through the decisions one after another without
 * leaving Home. Each is read and acted on here; once it is saved the next one
 * opens, and "Later" puts one off until tomorrow. An item leaves Home only
 * when its record no longer needs anyone. When the panel cannot decide one
 * (an older engine, a step that is not yours any more), it says so and links
 * to the full page.
 */
export function HomeDecisionPanel({
  run,
  open,
  leftOnHome,
  onOpenChange,
  onNext,
}: {
  run: DecisionRun<NeedsYouAction> | null;
  open: boolean;
  /** Everything still waiting, for the last screen. */
  leftOnHome: number;
  onOpenChange: (open: boolean) => void;
  onNext: (outcome: "made" | "later", note: DecisionNote) => void;
}) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<{ id: string; result: HomeDecisionResult } | null>(null);
  const [, startRefresh] = useTransition();
  const topRef = useRef<HTMLDivElement>(null);
  const action = run ? runItem(run) : null;
  const id = action?.id ?? null;
  const employeeId = action?.employeeId;
  const total = run?.items.length ?? 0;
  const position = (run?.index ?? 0) + 1;
  const finished = run !== null && action === null;

  useEffect(() => {
    if (!open || !id || loaded?.id === id) return;
    let live = true;
    loadHomeDecision(id, employeeId).then(
      (result) => live && setLoaded({ id, result }),
      () => live && setLoaded({ id, result: { kind: "page" } }),
    );
    return () => {
      live = false;
    };
  }, [open, id, employeeId, loaded?.id]);

  // The button just pressed is gone, so the keyboard moves to the top of what replaced it.
  const step = run?.index ?? 0;
  useEffect(() => {
    if (step > 0) topRef.current?.focus();
  }, [step]);

  useOptionKeys(open);

  const name = action ? (action.personName ?? action.shortTitle ?? action.title) : "";
  const result = loaded && loaded.id === id ? loaded.result : null;
  const decided = (word: string) => {
    onNext("made", { name, word });
    notifyInboxChanged();
    startRefresh(() => router.refresh());
  };

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        finished ? (
          "Done for now"
        ) : total > 1 ? (
          <>
            Decision {position} of {total}
            <span className="sr-only">: {action?.shortTitle ?? action?.title}</span>
          </>
        ) : (
          (action?.actionLabel ?? "Decision")
        )
      }
      subheader={
        total > 1 ? (
          <div className="nx-decision-progress" aria-hidden>
            <span style={{ transform: `scaleX(${(position - 1) / total})` }} />
          </div>
        ) : undefined
      }
      footer={
        action ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mr-auto"
              title="Puts it off until tomorrow. It still counts as waiting."
              onClick={() => onNext("later", { name, word: "put off until tomorrow" })}
            >
              Later
            </Button>
            <Link
              href={result && result.kind !== "page" ? result.href : action.href}
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Open the full page
              <ArrowUpRight aria-hidden />
            </Link>
          </>
        ) : undefined
      }
    >
      {/* Keyed, so nothing typed for one person is ever carried to the next. */}
      <div
        key={id ?? "finished"}
        ref={topRef}
        tabIndex={-1}
        data-testid="home-decision-panel"
        className="nx-decision-panel space-y-5 outline-none"
      >
        {run?.note ? (
          <p className="nx-decision-saved" role="status" data-testid="home-decision-saved">
            {run.note.word.startsWith("put off") ? <Clock aria-hidden /> : <CheckCircle2 aria-hidden />}
            {run.note.word.startsWith("put off")
              ? `${run.note.name}, ${run.note.word}`
              : `Saved: ${run.note.name}, ${run.note.word}`}
          </p>
        ) : null}
        {finished ? (
          <div className="nx-focus-clear" data-testid="home-decision-finished">
            <span className="nx-focus-clear-mark" aria-hidden>
              <CheckCircle2 />
            </span>
            <p className="text-lg font-semibold text-heading">{runSummary(run)}</p>
            <p className="text-sm text-muted-foreground">
              {leftOnHome === 0
                ? "Nothing else needs you."
                : `${leftOnHome === 1 ? "1 thing" : `${leftOnHome} things`} still on your list.`}
            </p>
            <Button type="button" size="lg" className="mt-4" onClick={() => onOpenChange(false)}>
              Back to Home
            </Button>
          </div>
        ) : null}
        {action ? (
          <div className="flex items-center gap-3.5">
            <ItemMark action={action} size="medium" />
            <div className="min-w-0">
              <DuePill action={action} withKind />
              <p className="mt-1 font-heading text-lg leading-snug font-semibold text-heading">
                {action.shortTitle ?? action.title}
              </p>
              <p className="text-sm text-muted-foreground" data-testid="home-decision-reason">
                {action.reason}
              </p>
            </div>
          </div>
        ) : null}
        {!action ? null : !result ? (
          <PanelSkeleton />
        ) : result.kind === "page" ? (
          <p className="text-sm text-muted-foreground">
            This one can&apos;t be decided here. Open the full page to see why and what to do.
          </p>
        ) : result.kind === "change" ? (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Who">
                {result.row.employee.name}
                {result.row.employee.number ? (
                  <span className="block text-xs text-muted-foreground">#{result.row.employee.number}</span>
                ) : null}
              </Fact>
              <Fact label="Asked">{formatDisplayDate(result.row.createdAt.slice(0, 10))}</Fact>
            </dl>
            <div className="rounded-lg border border-border p-3" data-testid="home-change-lines">
              <p className="mb-2 text-xs font-medium text-muted-foreground">What changes if you approve</p>
              <ChangeLines row={result.row} />
            </div>
            {result.row.note ? (
              <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
                <p className="text-xs font-medium text-muted-foreground">From {result.row.employee.name}</p>
                <p className="mt-1 whitespace-pre-line">{result.row.note}</p>
              </div>
            ) : null}
            <WhoDidWhat steps={result.row.people} />
            <DecideForm
              row={result.row}
              viewerUserId={result.viewerUserId}
              viewerEmployeeId={result.viewerEmployeeId}
              now={new Date().toISOString()}
              onDone={decided}
            />
          </>
        ) : result.kind === "task" ? (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Task">{result.task.label}</Fact>
              <Fact label={result.task.kind === "onboarding" ? "Joining" : "Leaving"}>
                {result.task.employeeName ?? "You"}
                {result.task.date ? (
                  <span className="block text-xs text-muted-foreground">
                    {result.task.kind === "onboarding" ? "Starts" : "Last day"} {formatDisplayDate(result.task.date)}
                  </span>
                ) : null}
              </Fact>
              {result.task.dueAt ? <Fact label="Due">{formatDisplayDate(result.task.dueAt.slice(0, 10))}</Fact> : null}
            </dl>
            <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm" data-testid="home-task-text">
              {result.task.instructions ? <p className="mb-2 whitespace-pre-line">{result.task.instructions}</p> : null}
              <p>{lifecycleTaskText(result.task)}</p>
              {result.task.note ? <p className="mt-2 text-muted-foreground">Reason: {result.task.note}</p> : null}
            </div>
            {result.task.link ? (
              <Link
                href={result.task.link.href}
                className={buttonVariants({ variant: result.task.canFinish ? "outline" : "default", size: "sm" })}
              >
                {result.task.link.label}
                <ArrowUpRight aria-hidden />
              </Link>
            ) : null}
            <OwnTaskActions
              kind={result.task.kind}
              taskId={result.task.id}
              canFinish={result.task.canFinish}
              canReport={result.task.canReport}
              canCheck={result.task.state === "CHECK"}
              onDone={decided}
            />
          </>
        ) : result.kind === "stock" ? (
          <>
            <dl className="nx-decision-facts">
              <Fact label="For">
                {result.forName}
                {result.requestedBy ? (
                  <span className="block text-xs text-muted-foreground">Asked by {result.requestedBy}</span>
                ) : null}
              </Fact>
              <Fact label="Asked">
                {formatDisplayDate(result.askedOn)}
                <span className="block text-xs text-muted-foreground">{result.number}</span>
              </Fact>
              {result.neededBy ? <Fact label="Needed by">{formatDisplayDate(result.neededBy)}</Fact> : null}
              {result.from ? <Fact label="Collect from">{result.from}</Fact> : null}
            </dl>
            <ul className="divide-y rounded-lg border border-border text-sm" data-testid="home-stock-lines">
              {result.lines.map((line) => (
                <li key={line.id} className="flex items-baseline justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 font-medium text-heading">{line.name}</span>
                  <span className="shrink-0 text-right">
                    {line.asked}
                    <span className="block text-xs text-muted-foreground">{line.availableNow} free now</span>
                  </span>
                </li>
              ))}
            </ul>
            {result.reason ? (
              <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
                <p className="text-xs font-medium text-muted-foreground">What it is for</p>
                <p className="mt-1 whitespace-pre-line">{result.reason}</p>
              </div>
            ) : null}
            {result.act ? (
              <DecisionForm act={result.act} onDecided={decided} />
            ) : (
              <StockDecideForm requestId={result.requestId} onDone={decided} />
            )}
          </>
        ) : result.kind === "contract" ? (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Who">
                {result.contract.employeeName} <span className="text-muted-foreground">#{result.contract.employeeNumber}</span>
                <span className="block text-xs text-muted-foreground">{result.contract.jobTitle}</span>
              </Fact>
              <Fact label={result.contract.endDate < result.today ? "Ended" : "Ends"}>
                {formatDisplayDate(result.contract.endDate)}
                <span className="block text-xs text-muted-foreground">{daysAway(result.contract.endDate, result.today)}</span>
              </Fact>
              <Fact label="Started">{formatDisplayDate(result.contract.startDate)}</Fact>
            </dl>
            <ContractEndChoices result={result} onDone={decided} />
          </>
        ) : result.kind === "probation" ? (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Who">
                {result.contract.employeeName}
                <span className="block text-xs text-muted-foreground">{result.positionTitle}</span>
              </Fact>
              <Fact label={result.probationEndDate < result.today ? "Probation ended" : "Probation ends"}>
                {formatDisplayDate(result.probationEndDate)}
              </Fact>
              <Fact label="Contract">
                {formatDisplayDate(result.contract.startDate)}
                {result.contract.endDate ? ` to ${formatDisplayDate(result.contract.endDate)}` : " onwards"}
              </Fact>
            </dl>
            <p className="text-xs text-muted-foreground">
              Probation reviews and the plan are on the full page.
            </p>
            <ProbationDecisionForm
              variant="panel"
              contract={result.contract}
              probationText=""
              canUseRegistry={result.canUseRegistry}
              today={result.today}
              onDone={decided}
            />
          </>
        ) : (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Who">
                {result.employeeName}
                {result.positionTitle ? (
                  <span className="block text-xs text-muted-foreground">{result.positionTitle}</span>
                ) : null}
              </Fact>
              <Fact label="Leave">{result.leaveTypeName}</Fact>
              <Fact label="Dates">
                {formatDisplayDate(result.startDate)}
                {result.endDate !== result.startDate ? ` to ${formatDisplayDate(result.endDate)}` : ""}
              </Fact>
              <Fact label="Asked for">
                {result.requestedQuantity} {result.unitLabel ?? "days"}
              </Fact>
              {result.availableAfterApprove !== null ? (
                <Fact label="Left if approved">
                  {result.availableAfterApprove} {result.unitLabel ?? "days"}
                </Fact>
              ) : null}
              {result.attachmentCount > 0 ? (
                <Fact label="Documents">
                  <span className="inline-flex items-center gap-1">
                    <Paperclip className="size-3.5" aria-hidden />
                    {result.attachmentCount} attached (open the full page to read them)
                  </span>
                </Fact>
              ) : null}
            </dl>
            {result.shortNoticeReason ? (
              <div className="rounded-lg border border-warning/30 bg-warning-bg p-3 text-sm text-warning-ink" data-testid="home-decision-short-notice">
                <p className="text-xs font-medium">
                  Short notice: {result.shortNoticeDaysGiven ?? 0} day{result.shortNoticeDaysGiven === 1 ? "" : "s"} given
                </p>
                <p className="mt-1 whitespace-pre-line">{result.shortNoticeReason}</p>
              </div>
            ) : null}
            {result.reason || result.employeeComment ? (
              <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
                <p className="text-xs font-medium text-muted-foreground">From {result.employeeName}</p>
                <p className="mt-1 whitespace-pre-line">{result.employeeComment ?? result.reason}</p>
              </div>
            ) : null}
            <div>
              <p className="mb-3 text-sm font-medium text-heading">Waiting on you: {result.act.stageName}</p>
              <DecisionForm act={result.act} onDecided={decided} />
            </div>
          </>
        )}
        {result && result.kind !== "page" && result.kind !== "task" ? (
          <p className="nx-decision-hint text-xs text-muted-foreground">
            Press a number to choose. Nothing is saved until you press the button.
          </p>
        ) : null}
      </div>
    </Drawer>
  );
}

/**
 * 1, 2 and 3 choose an option on the open decision. Options that only choose
 * (`data-option-pick`) are chosen; ones that would save are just focused, so
 * a number alone never saves anything. A save button that still needs a
 * reason sends the keyboard to the reason.
 */
function useOptionKeys(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (!/^[1-9]$/.test(event.key) || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement;
      if (target.closest("textarea, select, [contenteditable], input:not([type=radio])")) return;
      const panel = target.closest('[data-slot="drawer-content"]')?.querySelector(".nx-decision-panel");
      const option = panel?.querySelector<HTMLElement>(`[data-option="${event.key}"]`);
      if (!option) return;
      event.preventDefault();
      if (option.matches(":disabled")) {
        option.closest("form")?.querySelector("textarea")?.focus();
        return;
      }
      if (option.hasAttribute("data-option-pick")) option.click();
      (option.querySelector("input") ?? option).focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
}

function daysAway(date: string, today: string): string {
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (days === 0) return "Today";
  if (days > 0) return days === 1 ? "Tomorrow" : `In ${days} days`;
  return days === -1 ? "Yesterday" : `${-days} days ago`;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="nx-decision-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Placeholders the size of what is coming, instead of a spinner. */
function PanelSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {[60, 45, 70, 35].map((width, index) => (
        <Skeleton key={index} className="h-4" style={{ width: `${width}%` }} />
      ))}
      <Skeleton className="mt-4 h-24 w-full" />
    </div>
  );
}
