import { Bell, CircleOff, Pause, PenLine, SkipForward } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { RouteView } from "@/src/modules/governance/services/impact";

const LOOK = { ASSIGN: PenLine, HOLD: Pause, PASS_OVER: SkipForward, NOTIFY: Bell, CONSOLIDATE: PenLine, NOT_NEEDED: CircleOff } as const;
const RESULT = { HOLD: "On hold", PASS_OVER: "Passed over", NOTIFY: "Notice only", CONSOLIDATE: "Earlier signature used", NOT_NEEDED: "Not needed" } as const;

/** A worked-out route: who signs, in what capacity, and why. */
export function RouteSteps({ route }: { route: RouteView }) {
  if (route.message) return <p role="alert" className="text-sm text-destructive">{route.message}</p>;
  return (
    <div className="space-y-3 text-sm" data-testid="route-steps">
      {route.workflow ? <p className="text-muted-foreground">{route.workflow}{route.version ? `, version ${route.version}` : ""}</p> : null}
      <ol className="space-y-2">
        {route.stages.map((s) => {
          const Icon = LOOK[s.result];
          return (
            <li key={s.key} className="rounded-lg border border-border bg-card p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Icon className="size-4 text-muted-foreground" aria-hidden />
                <span className="font-medium">{s.name}</span>
                <span className="text-muted-foreground">{s.action}</span>
                {s.result !== "ASSIGN" ? <Badge variant={s.result === "HOLD" ? "warning" : "secondary"}>{RESULT[s.result]}</Badge> : null}
                {s.required > 1 ? <Badge variant="outline">{s.required} signatures</Badge> : null}
              </div>
              {s.officers.map((o, i) => (
                <p key={i} className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span>{[o.name, o.positionTitle].filter(Boolean).join(" · ")}</span>
                  {o.capacity !== "PRIMARY" ? <Badge variant="info">{o.capacityLabel}{o.onBehalfOf ? ` for ${o.onBehalfOf}` : ""}{o.reference ? ` · ${o.reference}` : ""}</Badge> : null}
                </p>
              ))}
              {s.note ? <p className="mt-1.5 text-muted-foreground">{s.note}</p> : null}
              {s.trace.length ? (
                <details className="mt-1.5 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">Why</summary>
                  <ul className="mt-1 space-y-0.5">{s.trace.map((t, i) => <li key={i}>{t.ok ? "Chosen. " : "Passed. "}{[t.officer, t.note].filter(Boolean).join(": ")}</li>)}</ul>
                </details>
              ) : null}
            </li>
          );
        })}
        <li className="flex items-center gap-2 rounded-lg border border-success/40 bg-success-bg p-3 text-success"><Bell className="size-4" aria-hidden />The employee is told automatically</li>
      </ol>
    </div>
  );
}
