"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { Check, Circle, CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { cancelRestore, type RestoreFormState } from "@/src/modules/admin/actions/backup-restore";
import { RESTORE_PICKUP_WARNING_MS, RESTORE_STAGES, stageStates, type RestoreProgress } from "@/src/modules/admin/lib/restore-progress";

const POLL_MS = 2_000;
const idle: RestoreFormState = { status: "idle", message: "" };

function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Follows one restore from request to finish. It keeps asking while the app
 * restarts underneath it, and never reloads by itself: the page it sits on
 * would fail to load, or drop to the sign-in page, before the result is read.
 */
export function RestoreProgressDialog({ runId, requestedAt, initial }: { runId: string; requestedAt: string; initial: RestoreProgress }) {
  const [progress, setProgress] = useState(initial);
  const [away, setAway] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [waited, setWaited] = useState(0);
  const [cancelState, cancel, cancelling] = useActionState(cancelRestore, idle);
  const finished = progress.status === "OK" || progress.status === "FAILED";

  useEffect(() => {
    if (finished) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const started = new Date(requestedAt).getTime();
    async function look() {
      try {
        const response = await fetch(`/api/restore-progress/${runId}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
        if (!response.ok) throw new Error("not back yet");
        const now = (await response.json()) as RestoreProgress;
        if (stopped) return;
        setAway(false);
        setProgress(now);
        if (now.status === "OK" || now.status === "FAILED") setHidden(false);
      } catch {
        if (!stopped) setAway(true);
      }
      if (stopped) return;
      setWaited(Date.now() - started);
      timer = setTimeout(look, POLL_MS);
    }
    timer = setTimeout(look, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [finished, requestedAt, runId]);

  // The app only goes away for the last stage, whatever it last managed to say.
  const shown: RestoreProgress = away && progress.status === "RUNNING" ? { ...progress, stage: "SWITCH", percent: Math.max(progress.percent, 75) } : progress;
  const states = stageStates(shown);
  const waiting = progress.status === "REQUESTED";
  const late = waiting && waited > RESTORE_PICKUP_WARNING_MS;

  const title =
    progress.status === "OK" ? "Backup restored" : progress.status === "FAILED" ? "The backup was not restored" : waiting ? "Waiting for the server" : "Restoring the backup";
  const description =
    progress.status === "OK"
      ? "Everything from the backup is in this install. Sign in with a user name and password from the backup; this install's old sign-in no longer works."
      : progress.status === "FAILED"
        ? progress.message
        : late
          ? "The server hasn't started this yet, which is longer than it should take. Its backup helper may have stopped. You can cancel and try again once it is running."
          : waiting
            ? "The server will start in a moment. On some servers this takes up to 5 minutes."
            : away
              ? "The app is offline while it switches over. This window carries on by itself when it is back."
              : "Keep this window open to follow it. Closing it doesn't stop the restore.";

  return (
    <>
      {hidden && !finished ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setHidden(false)} data-testid="restore-show-progress">
          <LoaderCircle className="animate-spin" aria-hidden />
          Show restore progress ({shown.percent}%)
        </Button>
      ) : null}
      <Dialog open={!hidden} onOpenChange={() => undefined}>
        <DialogContent showCloseButton={false} className="sm:max-w-md" data-testid="restore-progress" data-status={progress.status}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {progress.status === "OK" ? <CircleCheck className="size-5 text-success" aria-hidden /> : null}
              {progress.status === "FAILED" ? <CircleAlert className="size-5 text-destructive" aria-hidden /> : null}
              {title}
            </DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>

          {progress.status === "FAILED" ? null : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div
                  className="h-2 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Restore progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={shown.percent}
                >
                  <div
                    className={cn("h-full rounded-full bg-primary transition-[width] duration-500", !finished && "motion-safe:animate-pulse")}
                    style={{ width: `${shown.percent}%` }}
                  />
                </div>
                <p className="flex justify-between text-xs text-muted-foreground tabular-nums">
                  <span data-testid="restore-percent">{shown.percent}%</span>
                  {finished ? null : <span>{elapsed(waited)} so far</span>}
                </p>
              </div>
              <ol className="space-y-2">
                {RESTORE_STAGES.map((stage, index) => (
                  <li
                    key={stage.code}
                    className={cn("flex items-center gap-2", states[index] === "waiting" ? "text-muted-foreground" : "text-heading", states[index] === "current" && "font-medium")}
                    data-state={states[index]}
                    aria-current={states[index] === "current" ? "step" : undefined}
                  >
                    {states[index] === "done" ? (
                      <Check className="size-4 shrink-0 text-success" aria-hidden />
                    ) : states[index] === "current" ? (
                      <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden />
                    ) : (
                      <Circle className="size-4 shrink-0" aria-hidden />
                    )}
                    {stage.label}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {progress.status === "OK" ? (
            <p className="text-muted-foreground">
              Reminders and emails are paused. After checking people, payroll and documents, switch them on in Settings → Backups.
            </p>
          ) : null}
          {cancelState.status === "error" && waiting ? (
            <p className="text-destructive" role="alert">
              {cancelState.message}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            {waiting ? (
              <Button
                type="button"
                variant="outline"
                disabled={cancelling}
                data-testid="restore-cancel"
                onClick={() => {
                  const formData = new FormData();
                  formData.set("run", runId);
                  startTransition(() => cancel(formData));
                }}
              >
                Cancel restore
              </Button>
            ) : null}
            {finished ? (
              // Full page loads on purpose: after a restore nothing this page holds is valid.
              <Button type="button" onClick={() => window.location.assign(progress.status === "OK" ? "/login" : "/settings/backups")} data-testid="restore-finish">
                {progress.status === "OK" ? "Sign in" : "Close"}
              </Button>
            ) : (
              <Button type="button" variant="ghost" onClick={() => setHidden(true)}>
                Hide
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
