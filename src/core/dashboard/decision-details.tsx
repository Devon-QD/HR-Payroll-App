"use client";

import Link from "next/link";
import { useEffect, type RefObject } from "react";
import { ArrowUpRight, Paperclip } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { ContractEndChoices } from "@/src/core/dashboard/contract-end-choices";
import type { HomeDecisionResult } from "@/src/core/dashboard/home-decision";
import { formatDisplayDate } from "@/src/lib/format";
import { DecisionForm } from "@/src/modules/governance/components/decision-forms";
import { DecideForm } from "@/src/modules/hr/components/change-request-queue";
import { ChangeLines } from "@/src/modules/hr/components/my-details-changes";
import { OwnTaskActions } from "@/src/modules/hr/components/own-task-actions";
import { ProbationDecisionForm } from "@/src/modules/hr/components/probation-decision-form";
import { lifecycleTaskText } from "@/src/modules/hr/lib/lifecycle-task-text";
import { StockDecideForm, StockGiveOutForm } from "@/src/modules/inventory/components/stock-decide-form";

export type DecidableResult = Exclude<HomeDecisionResult, { kind: "page" }>;

/**
 * One decision: the facts, then the form that records it. The same thing on
 * Home, in To do and on each approval list, so a request reads and is decided
 * the same way wherever it is opened. Every form's action checks again.
 */
export function DecisionDetails({ result, onDone }: { result: DecidableResult; /** After a save, with how it went. */ onDone: (word: string) => void }) {
  const details =
    result.kind === "change" ? (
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
              onDone={onDone}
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
              onDone={onDone}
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
                    <span className="block text-xs text-muted-foreground">
                      {result.giveOut ? (line.held ? `${line.held} held` : "Nothing held yet") : `${line.availableNow} free now`}
                    </span>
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
            {result.giveOut ? (
              <StockGiveOutForm requestId={result.requestId} anythingHeld={result.giveOut.anythingHeld} href={result.href} onDone={onDone} />
            ) : result.act ? (
              <DecisionForm act={result.act} onDecided={onDone} />
            ) : (
              <StockDecideForm requestId={result.requestId} onDone={onDone} />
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
            <ContractEndChoices result={result} onDone={onDone} />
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
              onDone={onDone}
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
              <Fact label="Also away">
                {result.alsoAway.length === 0 ? (
                  "Nobody in their department"
                ) : (
                  <span className="text-destructive" data-testid="decision-also-away">
                    {result.alsoAway.slice(0, 3).map((other) => (
                      <span key={other.id} className="block">
                        {other.name}, {dateSpan(other.startDate, other.endDate)}
                      </span>
                    ))}
                    {result.alsoAway.length > 3 ? <span className="block">and {result.alsoAway.length - 3} more</span> : null}
                  </span>
                )}
              </Fact>
              {result.coverName ? <Fact label="Cover">{result.coverName}</Fact> : null}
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
              <DecisionForm act={result.act} onDecided={onDone} />
            </div>
          </>
        );
  return (
    <>
      {details}
      {result.kind !== "task" && !(result.kind === "stock" && result.giveOut) ? (
        <p className="nx-decision-hint text-xs text-muted-foreground">
          Press a number to choose. Nothing is saved until you press the button.
        </p>
      ) : null}
    </>
  );
}

/**
 * 1, 2 and 3 choose an option on the open decision. Options that only choose
 * (`data-option-pick`) are chosen; ones that would save are just focused, so
 * a number alone never saves anything. A save button that still needs a
 * reason sends the keyboard to the reason. `inline` is a decision shown on the
 * page itself (To do) rather than in a side panel.
 */
export function useOptionKeys(open: boolean, inline?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (!/^[1-9]$/.test(event.key) || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement;
      if (target.closest("textarea, select, [contenteditable], input:not([type=radio])")) return;
      const panel = inline
        ? target.closest('[role="dialog"], [role="menu"]')
          ? null
          : inline.current
        : target.closest('[data-slot="drawer-content"]')?.querySelector(".nx-decision-panel");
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
  }, [open, inline]);
}

function dateSpan(start: string, end: string): string {
  const first = formatDisplayDate(start);
  const last = formatDisplayDate(end);
  return first === last ? first : `${first} to ${last}`;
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
