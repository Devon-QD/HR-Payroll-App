import type { ReactNode } from "react";
import { Bell, Check, CircleDashed, GitBranch, History, Pause, SkipForward } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDateTime } from "@/src/lib/format";
import { AssignByHandForm } from "@/src/modules/governance/components/decision-forms";
import type { GovernedRequest, GovernedStage } from "@/src/modules/governance/data/my-tasks";
import { CAPACITY_LABEL, type Capacity } from "@/src/modules/governance/lib/authority";
import { ACTION_LABEL, type StageAction } from "@/src/modules/governance/lib/model";

const STATUS: Record<GovernedStage["status"], { label: string; variant: "success" | "info" | "warning" | "secondary"; tone: string; icon: typeof Check }> = {
  DONE: { label: "Done", variant: "success", tone: "border-success/40 bg-success-bg text-success", icon: Check },
  CURRENT: { label: "With them now", variant: "info", tone: "border-primary/40 bg-tint text-primary", icon: CircleDashed },
  HELD: { label: "On hold", variant: "warning", tone: "border-warning/40 bg-warning/10 text-warning-ink", icon: Pause },
  SKIPPED: { label: "Passed over", variant: "secondary", tone: "border-border bg-muted text-muted-foreground", icon: SkipForward },
  WAITING: { label: "Not reached", variant: "secondary", tone: "border-border bg-muted text-muted-foreground", icon: CircleDashed },
};

/** Stages, signatures, who holds each one and why, then the history. */
export function GovernedRequestSection({ workflow, people, title = "Approval route", intro = null, alsoTold }: { /** Who is told of an approval besides the employee, e.g. HR. */ alsoTold?: string; workflow: GovernedRequest; people: { id: string; name: string }[]; title?: string; /** Shown above the stages, e.g. links to a corrected request. */ intro?: ReactNode }) {
  return (
    <>
      <CalmCard icon={GitBranch} title={title} meta={<span className="text-xs text-muted-foreground">{workflow.workflowName}{workflow.version ? ` · version ${workflow.version}` : ""}</span>}>
        {intro ? <div className="mb-3 space-y-1">{intro}</div> : null}
        <ol className="space-y-0" data-testid="governed-stages">
          {workflow.stages.map((s) => {
            const look = STATUS[s.status];
            return (
              <li key={s.key} className="relative flex gap-3 pb-4">
                <div className="flex flex-col items-center">
                  <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full border", look.tone)}><look.icon className="size-3.5" aria-hidden /></span>
                  <span className="mt-1 w-px flex-1 bg-border" aria-hidden />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-sm font-medium">{s.name}<span className="ml-2 text-xs font-normal text-muted-foreground">{ACTION_LABEL[s.action as StageAction] ?? s.action}</span></p>
                    <Badge variant={look.variant}>{look.label}</Badge>
                  </div>
                  {s.statements.map((x, i) => (
                    <div key={i} className="text-sm">
                      <p>{x.text}</p>
                      <p className="text-xs text-muted-foreground">{formatDisplayDateTime(x.at)}</p>
                      {x.comment ? <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{x.comment}</p> : null}
                    </div>
                  ))}
                  {s.officers.map((o) => (
                    <div key={o.taskId} className="flex flex-wrap items-center gap-2 text-sm">
                      <span>{[o.name, o.positionTitle].filter(Boolean).join(" · ")}</span>
                      {o.onBehalfOfName ? <Badge variant="info">For {o.onBehalfOfName}</Badge> : null}
                      {o.capacity !== "PRIMARY" ? <Badge variant="outline">{CAPACITY_LABEL[o.capacity as Capacity] ?? o.capacity}</Badge> : null}
                      <span className="text-xs text-muted-foreground">Since {formatDisplayDateTime(o.since)}</span>
                      {workflow.canReassign && o.canReassign ? <AssignByHandForm taskId={o.taskId} stageName={s.name} people={people} /> : null}
                    </div>
                  ))}
                  {s.status === "HELD" ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-warning-ink">
                      <span>{s.note ?? "Nobody eligible can sign this now. It is held, not skipped."}</span>
                      {workflow.canReassign && s.heldTaskId ? <AssignByHandForm taskId={s.heldTaskId} stageName={s.name} people={people} /> : null}
                    </div>
                  ) : s.note && s.status !== "WAITING" ? <p className="text-xs text-muted-foreground">{s.note}</p> : null}
                  {s.trace.length ? (
                    <details className="text-xs text-muted-foreground">
                      <summary className="cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40">Why this officer</summary>
                      <ul className="mt-1.5 space-y-1">
                        {s.trace.map((t, i) => <li key={i} className="flex gap-2"><span className={t.ok ? "text-success" : "text-muted-foreground"}>{t.ok ? "Chosen" : "Passed"}</span><span>{[t.officer, t.note].filter(Boolean).join(": ")}</span></li>)}
                      </ul>
                    </details>
                  ) : null}
                </div>
              </li>
            );
          })}
          <li className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-success/40 bg-success-bg text-success"><Bell className="size-3.5" aria-hidden /></span>
            <div className="pt-0.5">
              <p className="text-sm font-medium">{alsoTold ? `Employee and ${alsoTold} told` : "Employee told"}</p>
              <p className="text-xs text-muted-foreground">{workflow.employeeNotified ? formatDisplayDateTime(workflow.employeeNotified.at) : "Automatic after the last stage"}</p>
            </div>
          </li>
        </ol>
      </CalmCard>
      <details className="nx-calm-card group">
        <summary className="flex cursor-pointer items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
          <History className="size-4 text-muted-foreground" aria-hidden /><h2 className="nx-calm-card-title">History</h2>
        </summary>
        <ul className="mt-3 space-y-2 text-sm">
          {workflow.history.map((e) => (
            <li key={e.id}>
              <p>{e.text}</p>
              <p className="text-xs text-muted-foreground">{[e.by, formatDisplayDateTime(e.at)].filter(Boolean).join(" · ")}</p>
              {e.comment ? <p className="whitespace-pre-wrap text-muted-foreground">{e.comment}</p> : null}
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
