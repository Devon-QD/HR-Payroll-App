import type { AutosaveStatus } from "@/src/lib/use-autosave";
import { APP_TIME_ZONE } from "@/src/lib/today";

const time = (at: Date) => new Intl.DateTimeFormat("en-TT", { hour: "numeric", minute: "2-digit", timeZone: APP_TIME_ZONE }).format(at);

/** Beside the buttons of a form that saves itself. */
export function AutosaveNote({ status }: { status: AutosaveStatus }) {
  return (
    <span aria-live="polite" data-testid="autosave" data-state={status.kind} className={status.kind === "failed" ? "text-destructive" : "text-muted-foreground"}>
      {status.kind === "saving" ? "Saving…" : status.kind === "saved" ? `Draft saved at ${time(status.at)}` : status.kind === "failed" ? status.message : "Your draft saves as you go"}
    </span>
  );
}
