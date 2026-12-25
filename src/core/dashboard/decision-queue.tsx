"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { advanceRun, startRun, type DecisionRun } from "@/src/core/dashboard/decision-run";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import { HomeDecisionPanel } from "@/src/core/dashboard/home-decision-panel";

import "./dashboard-spotlight.css";
import "./needs-you-focus.css";

/** What "Later" does on a list: the row is still there, so nothing is hidden. */
const LEFT_FOR_NOW = "left for now";

const DecideContext = createContext<((id: string) => void) | null>(null);

/**
 * An approval list whose rows are decided in Home's side panel, one after
 * another. Wrap the page's content in it and give each row a DecideButton.
 * Keep it mounted when the list is empty: the panel's last screen is in it.
 */
export function DecisionQueue({ actions, children }: { /** In the order they are listed. */ actions: NeedsYouAction[]; children: ReactNode }) {
  const [run, setRun] = useState<DecisionRun<NeedsYouAction> | null>(null);
  const [open, setOpen] = useState(false);
  const decide = useMemo(
    () => (id: string) => {
      setRun(startRun(actions, id));
      setOpen(true);
    },
    [actions],
  );
  return (
    <DecideContext.Provider value={decide}>
      {children}
      <HomeDecisionPanel
        run={run}
        open={open}
        leftOnHome={actions.filter((action) => !run?.made.includes(action.id)).length}
        onOpenChange={setOpen}
        onNext={(outcome, note) => {
          if (!run) return;
          // One decision on its own needs no summary: the toast has said it.
          if (run.items.length === 1) setOpen(false);
          else setRun(advanceRun(run, outcome, note, actions.map((action) => action.id)));
        }}
        laterWord={LEFT_FOR_NOW}
        laterHint="Goes to the next one. This stays on the list."
        closeLabel="Back to the list"
      />
    </DecideContext.Provider>
  );
}

/** Opens one row in the panel; the others follow it. */
export function DecideButton({ id, name, label = "Decide" }: { id: string; /** Said to screen readers: "Decide: Morgan Chen". */ name: string; label?: string }) {
  const decide = useContext(DecideContext);
  return (
    <Button type="button" size="sm" className="max-md:h-10" aria-label={`${label}: ${name}`} data-testid="decide-row" data-decision-id={id} onClick={() => decide?.(id)}>
      {label}
    </Button>
  );
}
