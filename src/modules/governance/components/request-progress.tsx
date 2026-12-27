import { AlertCircle, Check, CheckCircle2, CircleDashed, Clock, PauseCircle, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import type { RequestProgress as Progress } from "@/src/modules/governance/lib/progress";

const LOOK: Record<Progress["tone"], { icon: typeof Check; tone: string }> = {
  you: { icon: AlertCircle, tone: "text-warning-ink" }, moving: { icon: Clock, tone: "text-primary" }, held: { icon: PauseCircle, tone: "text-warning-ink" },
  good: { icon: CheckCircle2, tone: "text-success" }, bad: { icon: XCircle, tone: "text-destructive" }, closed: { icon: CircleDashed, tone: "text-muted-foreground" },
};

/** The employee's view of their own request: where it is and what they must do. */
export function RequestProgress({ progress, submittedAt }: { progress: Progress; submittedAt: string | null }) {
  const look = LOOK[progress.tone], moving = !["good", "bad", "closed"].includes(progress.tone);
  return (
    <section className="nx-calm-card space-y-4" aria-label="Progress" data-testid="request-progress">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 items-start gap-3">
          <look.icon className={cn("mt-0.5 size-5 shrink-0", look.tone)} aria-hidden />
          <div className="min-w-0"><h2 className="text-base font-semibold text-heading">{progress.headline}</h2>{progress.detail ? <p className="text-sm text-muted-foreground">{progress.detail}</p> : null}</div>
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {submittedAt ? <div><dt className="text-xs text-muted-foreground">Sent</dt><dd>{formatDisplayDate(submittedAt)}</dd></div> : null}
          {moving && progress.total > 1 ? <div><dt className="text-xs text-muted-foreground">Steps done</dt><dd className="tabular-nums">{progress.done} of {progress.total}</dd></div> : null}
          {progress.acknowledgedAt ? <div><dt className="text-xs text-muted-foreground">You signed</dt><dd>{formatDisplayDate(progress.acknowledgedAt)}</dd></div> : null}
        </dl>
      </div>
      {progress.steps.length > 1 ? (
        <ol className="grid gap-2 sm:flex sm:flex-wrap sm:gap-x-5">
          {progress.steps.map((s) => (
            <li key={s.key} className={cn("flex items-center gap-2 text-sm", s.state === "NEXT" && "text-muted-foreground")} aria-current={s.state === "NOW" ? "step" : undefined}>
              <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", s.state === "DONE" ? "border-success/40 bg-success-bg text-success" : s.state === "NOW" ? "border-primary bg-tint" : "border-border")} aria-hidden>{s.state === "DONE" ? <Check className="size-3" /> : s.state === "NOW" ? <span className="size-2 rounded-full bg-primary" /> : null}</span>
              <span className={s.state === "NOW" ? "font-medium" : undefined}>{s.name}<span className="sr-only">{s.state === "DONE" ? ", done" : s.state === "NOW" ? ", now" : ", still to come"}</span></span>
            </li>
          ))}
        </ol>
      ) : null}
      {progress.todo.length ? <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="progress-todo"><p className="font-medium">What you need to do</p><ul className="mt-1 list-disc space-y-0.5 pl-5">{progress.todo.map((t) => <li key={t}>{t}</li>)}</ul></div> : null}
      {progress.comments.length ? <div className="space-y-2 text-sm"><p className="font-medium">Comments</p>{progress.comments.slice(0, 3).map((c, i) => <blockquote key={i} className="border-l-2 border-border pl-3"><p className="whitespace-pre-wrap">{c.text}</p><footer className="text-xs text-muted-foreground">{c.stage} · {formatDisplayDate(c.at)}</footer></blockquote>)}</div> : null}
    </section>
  );
}
