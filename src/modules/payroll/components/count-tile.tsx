import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

const TONE = {
  blocked: "bg-destructive-bg text-destructive",
  check: "bg-warning-bg text-warning-ink",
  ready: "bg-success-bg text-success",
  note: "bg-muted text-muted-foreground",
} as const;

export type CountTileTone = keyof typeof TONE;

/** The number in front of a line of the list: how many people it is about. */
export function CountTile({ tone, count }: { tone: CountTileTone; count: number }) {
  return (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg text-base font-bold tabular-nums", TONE[tone])}>
      {tone === "ready" ? <Check className="size-4" strokeWidth={2.5} aria-hidden /> : count > 0 ? count : <span aria-hidden>i</span>}
    </span>
  );
}
