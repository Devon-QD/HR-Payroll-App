"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, CircleCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { changeSetupChecklist } from "@/src/modules/admin/actions/setup-checklist";
import { SetupProgress } from "@/src/modules/admin/components/setup-progress";
import {
  nextStepText,
  SETUP_GROUPS,
  type SetupChange,
  type SetupChecklist,
  type SetupGroupId,
  type SetupStep,
  type SetupStepId,
} from "@/src/modules/admin/lib/setup-checklist";

const card = "rounded-xl border border-border bg-card px-4 sm:px-5";
type Said = { message: string; undo: SetupChange | null };

export function SetupChecklistList({ checklist, canStartRun }: { checklist: SetupChecklist; canStartRun: boolean }) {
  const { steps, skipped, done, total, next } = checklist;
  const router = useRouter();
  const [open, setOpen] = useState<SetupStepId | null>(next?.id ?? null);
  const [shown, setShown] = useState<SetupGroupId[]>([]);
  const [said, setSaid] = useState<Said | null>(null);
  const [pending, start] = useTransition();
  const banner = useRef<HTMLDivElement>(null);

  const change = (what: SetupChange, then: Said) =>
    start(async () => {
      const result = await changeSetupChecklist(what).catch(() => null);
      if (!result?.ok) {
        toast.error(result?.message ?? "Your change was not saved. Check your connection and try again.");
        return;
      }
      setSaid(then);
      setOpen(null);
      router.refresh();
      banner.current?.scrollIntoView({ block: "nearest" });
    });
  const check = () =>
    change({ kind: "rates", on: true }, { message: "Rates marked as checked by you today.", undo: { kind: "rates", on: false } });
  const skip = (step: SetupStep) =>
    change(
      { kind: "skip", step: step.id, on: true },
      { message: `${step.title} is off your list.`, undo: { kind: "skip", step: step.id, on: false } },
    );
  const putBack = (what: SetupChange) => change(what, { message: "Back on your list.", undo: null });

  return (
    <div className="space-y-5" data-testid="setup-checklist">
      <section className={cn(card, "space-y-3 py-4")} aria-labelledby="setup-progress">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <h2 id="setup-progress" className="text-lg font-semibold text-heading">
              {next ? `${done} of ${total} done` : "You’re ready for your first pay run"}
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {next
                ? `Next: ${nextStepText(next.title)}. Steps tick themselves off when the app finds what it needs.`
                : steps.some((step) => !step.done) ? "Everything you need is in. The “Good to have” steps can wait." : "Everything is in."}
            </p>
          </div>
          {!next && canStartRun ? (
            <Button size="lg" nativeButton={false} render={<Link href="/payroll/runs/new" />}>Start a pay run</Button>
          ) : null}
        </div>
        <SetupProgress done={done} total={total} />
      </section>

      {/* Always there so it is read out; takes no room until it says something. */}
      <div ref={banner} role="status" className={said ? undefined : "mb-0!"}>
        {said ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/40 bg-success-bg px-4 py-3 text-sm sm:px-5">
            <CircleCheck className="size-5 shrink-0 text-success" aria-hidden />
            <span className="min-w-0 flex-1 basis-56 font-semibold">{said.message}</span>
            {said.undo ? (
              <Button type="button" variant="outline" size="lg" disabled={pending} onClick={() => putBack(said.undo!)}>Undo</Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {SETUP_GROUPS.map((group) => {
        const rows = steps.filter((step) => step.group === group.id);
        if (rows.length === 0) return null;
        const ticked = rows.filter((step) => step.done).length;
        const full = ticked === rows.length;
        const isShown = !full || shown.includes(group.id);
        return (
          <section key={group.id} className={card} aria-labelledby={`setup-${group.id}`} data-testid={`setup-group-${group.id}`}>
            <div className="flex min-h-16 items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                <h2 id={`setup-${group.id}`} className="text-base font-semibold text-heading">{group.title}</h2>
                <span className={cn("text-[0.8125rem]", full ? "text-success" : "text-muted-foreground")}>
                  {full ? `All ${ticked} done` : `${ticked} of ${rows.length} done`}
                </span>
              </div>
              {full ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  className="shrink-0"
                  aria-expanded={isShown}
                  aria-label={`${isShown ? "Hide" : "Show"} ${group.title}`}
                  onClick={() => setShown((was) => (isShown ? was.filter((id) => id !== group.id) : [...was, group.id]))}
                >
                  {isShown ? "Hide" : "Show"}
                </Button>
              ) : null}
            </div>
            {isShown ? (
              <ul>
                {rows.map((step) => {
                  const isOpen = open === step.id;
                  const verb = isOpen ? "Close" : step.done ? "Open" : "Start";
                  return (
                    <li key={step.id} className="border-t border-border" data-testid={`setup-step-${step.id}`} data-done={step.done || undefined}>
                      <div className="flex items-center gap-3 py-3.5 sm:gap-4">
                        <span
                          role="img"
                          aria-label={step.done ? "Done" : "Not done"}
                          className={cn(
                            "flex size-7.5 shrink-0 items-center justify-center rounded-full border-2",
                            step.done ? "border-success bg-success text-card" : isOpen ? "border-primary" : "border-muted-foreground/60",
                          )}
                        >
                          {step.done ? <Check className="size-4" strokeWidth={2.5} aria-hidden /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[0.9375rem] font-semibold text-heading">{step.title}</span>
                          <span className="block text-[0.8125rem] text-muted-foreground">{step.found}</span>
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="lg"
                          className="shrink-0"
                          aria-expanded={isOpen}
                          aria-label={`${verb} ${step.title}`}
                          onClick={() => setOpen(isOpen ? null : step.id)}
                        >
                          {verb}
                        </Button>
                      </div>
                      {isOpen ? (
                        <div className="mb-4 space-y-3.5 rounded-xl bg-muted/50 p-4">
                          <p className="max-w-prose text-sm">{step.why}</p>
                          <div className="flex flex-wrap gap-2">
                            <Button size="lg" nativeButton={false} render={<Link href={step.go.href} />}>{step.go.label}</Button>
                            {step.also ? (
                              <Button variant="outline" size="lg" nativeButton={false} render={<Link href={step.also.href} />}>{step.also.label}</Button>
                            ) : null}
                            {step.canCheck ? (
                              <Button type="button" variant="outline" size="lg" disabled={pending} onClick={check}>I have checked them</Button>
                            ) : null}
                            {step.canSkip ? (
                              <Button type="button" variant="ghost" size="lg" disabled={pending} onClick={() => skip(step)}>We don’t need this</Button>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        );
      })}

      {skipped.length > 0 ? (
        <section className={card} aria-labelledby="setup-skipped" data-testid="setup-skipped">
          <h2 id="setup-skipped" className="flex min-h-14 items-center text-base font-semibold text-heading">Not needed</h2>
          <ul>
            {skipped.map((step) => (
              <li key={step.id} className="flex items-center gap-3 border-t border-border py-3">
                <span className="min-w-0 flex-1 text-sm text-muted-foreground">{step.title}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={pending}
                  aria-label={`Put ${step.title} back`}
                  onClick={() => putBack({ kind: "skip", step: step.id, on: false })}
                >
                  Put it back
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
