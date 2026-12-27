"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CheckCircle2, Clock } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { loadHomeDecision, type HomeDecisionResult } from "@/src/core/dashboard/home-decision";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import { peopleAnswered, PUT_OFF, runItem, runSummary, type DecisionNote, type DecisionRun } from "@/src/core/dashboard/decision-run";
import { DuePill, ItemMark } from "@/src/core/dashboard/needs-you-item";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";
import { DecisionDetails, useOptionKeys } from "@/src/core/dashboard/decision-details";

/**
 * Home's side panel: go through the decisions one after another without
 * leaving Home. Each is read and acted on here; once it is saved the next one
 * opens, and "Later" puts one off until tomorrow. An item leaves Home only
 * when its record no longer needs anyone. When the panel cannot decide one
 * (an older engine, a step that is not yours any more), it says so and links
 * to the full page. The approval lists use it too (DecisionQueue): there
 * "Later" only leaves one for now, since the list itself still shows it.
 */
export function HomeDecisionPanel({
  run,
  open,
  leftOnHome,
  onOpenChange,
  onNext,
  laterWord = PUT_OFF,
  laterHint = "Puts it off until tomorrow. It still counts as waiting.",
  closeLabel = "Back to Home",
}: {
  run: DecisionRun<NeedsYouAction> | null;
  open: boolean;
  /** Everything still waiting, for the last screen. */
  leftOnHome: number;
  onOpenChange: (open: boolean) => void;
  onNext: (outcome: "made" | "later", note: DecisionNote) => void;
  /** What "Later" does here, said after the name: "put off until tomorrow". */
  laterWord?: string;
  laterHint?: string;
  closeLabel?: string;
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
              title={laterHint}
              onClick={() => onNext("later", { name, word: laterWord })}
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
            {run.note.word === laterWord ? <Clock aria-hidden /> : <CheckCircle2 aria-hidden />}
            {run.note.word === laterWord
              ? `${run.note.name}, ${run.note.word}`
              : `Saved: ${run.note.name}, ${run.note.word}`}
          </p>
        ) : null}
        {finished ? (
          <div className="nx-focus-clear" data-testid="home-decision-finished">
            <span className="nx-focus-clear-mark" aria-hidden>
              <CheckCircle2 />
            </span>
            <p className="text-lg font-semibold text-heading">{runSummary(run, laterWord)}</p>
            <p className="text-sm text-muted-foreground">
              {peopleAnswered(run) ? `${peopleAnswered(run)} ` : null}
              {leftOnHome === 0
                ? "Nothing else needs you."
                : `${leftOnHome === 1 ? "1 thing" : `${leftOnHome} things`} still on your list.`}
            </p>
            <Button type="button" size="lg" className="mt-4" onClick={() => onOpenChange(false)}>
              {closeLabel}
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
        ) : (
          <DecisionDetails result={result} onDone={decided} />
        )}
      </div>
    </Drawer>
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
