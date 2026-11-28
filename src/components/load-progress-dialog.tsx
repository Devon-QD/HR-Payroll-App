"use client";

import { useEffect, type Dispatch, type SetStateAction } from "react";

import { ProgressFill } from "@/src/components/progress-fill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type LoadProgressState<P extends string> = {
  open: boolean;
  phase: P;
  pct: number;
  status: string;
  canCancel: boolean;
};

const IDLE = {
  open: false,
  pct: 0,
  status: "",
  canCancel: true,
} as const;

export function idleLoad<P extends string>(phase: P): LoadProgressState<P> {
  return { ...IDLE, phase };
}

/** Determinate fill toward the current phase cap. */
export function useLoadProgressTick<P extends string>(
  load: LoadProgressState<P>,
  caps: Record<P, number>,
  setLoad: Dispatch<SetStateAction<LoadProgressState<P>>>,
) {
  useEffect(() => {
    if (!load.open) return;
    const tick = window.setInterval(() => {
      setLoad((cur) => {
        if (!cur.open) return cur;
        const cap = caps[cur.phase];
        if (cur.pct >= cap) return cur;
        return { ...cur, pct: Math.min(cap, cur.pct + 4) };
      });
    }, 180);
    return () => window.clearInterval(tick);
  }, [load.open, load.phase, caps, setLoad]);
}

/**
 * Blocking square frosted progress dialog. Cancel is omitted once
 * `canCancel` is false (irreversible write has started).
 */
export function LoadProgressDialog({
  open,
  status,
  description,
  pct,
  canCancel,
  onCancel,
  label,
}: {
  open: boolean;
  status: string;
  description: string;
  pct: number;
  canCancel: boolean;
  onCancel: () => void;
  label: string;
}) {
  return (
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(v) => {
        if (!v && canCancel) onCancel();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="panel-float z-[80] rounded-none sm:max-w-sm"
      >
        <DialogHeader>
          <DialogTitle>{status || "Working…"}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <ProgressFill value={pct} layout="inline" label={label} />
        {canCancel ? (
          <DialogFooter className="rounded-none">
            <Button
              type="button"
              variant="outline"
              className="rounded-none"
              onClick={onCancel}
            >
              Cancel
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
