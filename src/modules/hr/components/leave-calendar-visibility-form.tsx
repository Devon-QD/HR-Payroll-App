"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  saveLeaveCalendarVisibility,
  type LeaveCalendarVisibilityState,
} from "@/src/modules/hr/actions/save-leave-calendar-visibility";
import {
  LEAVE_CALENDAR_VISIBILITY_LABELS,
  LEAVE_CALENDAR_VISIBILITY_MODES,
  type LeaveCalendarVisibility,
  type LeaveCalendarVisibilityMode,
} from "@/src/modules/hr/lib/leave-calendar-visibility";

const idle: LeaveCalendarVisibilityState = { status: "idle", message: "" };

export function LeaveCalendarVisibilityForm({ current }: { current: LeaveCalendarVisibility }) {
  const router = useRouter();
  const [mode, setMode] = useState<LeaveCalendarVisibilityMode>(current.mode);
  const [peers, setPeers] = useState(current.managersSeePeers);
  const [today, setToday] = useState(current.everyoneSeesOutToday);
  const [run, pending] = useToastAction(saveLeaveCalendarVisibility, idle, () => router.refresh());
  const unchanged =
    current.saved &&
    mode === current.mode &&
    peers === current.managersSeePeers &&
    today === current.everyoneSeesOutToday;

  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-5" data-testid="whos-out-visibility-form">
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-heading">Who can see whose leave</legend>
        {LEAVE_CALENDAR_VISIBILITY_MODES.map((option) => (
          <label
            key={option}
            className="flex items-start gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-tint"
          >
            <input
              type="radio"
              name="mode"
              value={option}
              checked={mode === option}
              onChange={() => setMode(option)}
              disabled={pending}
              className="mt-0.5 size-4"
              data-testid={`whos-out-visibility-${option}`}
            />
            <span>
              <span className="block text-sm font-medium text-heading">
                {LEAVE_CALENDAR_VISIBILITY_LABELS[option].label}
              </span>
              <span className="block text-sm text-muted-foreground">
                {LEAVE_CALENDAR_VISIBILITY_LABELS[option].description}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-heading">Also</legend>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="managersSeePeers"
            checked={peers}
            onChange={(e) => setPeers(e.target.checked)}
            disabled={pending}
            className="mt-0.5 size-4"
            data-testid="whos-out-visibility-peers"
          />
          <span>
            <span className="block text-sm font-medium text-heading">Managers can see each other&apos;s leave</span>
            <span className="block text-sm text-muted-foreground">
              Managers who report to the same person see each other in full, so they can plan around each
              other. Nobody sees upward.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="everyoneSeesOutToday"
            checked={today}
            onChange={(e) => setToday(e.target.checked)}
            disabled={pending}
            className="mt-0.5 size-4"
            data-testid="whos-out-visibility-today"
          />
          <span>
            <span className="block text-sm font-medium text-heading">Everyone can see who is out today</span>
            <span className="block text-sm text-muted-foreground">
              Anyone on leave today shows to everyone, as a name and dates only.
            </span>
          </span>
        </label>
      </fieldset>
      <Button type="submit" disabled={pending || unchanged} data-testid="whos-out-visibility-save">
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
