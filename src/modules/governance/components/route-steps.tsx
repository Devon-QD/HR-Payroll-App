import { Bell, CircleOff, Pause, PenLine, SkipForward } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { RouteView } from "@/src/modules/governance/services/impact";

const LOOK = { ASSIGN: PenLine, HOLD: Pause, PASS_OVER: SkipForward, NOTIFY: Bell, CONSOLIDATE: PenLine, NOT_NEEDED: CircleOff } as const;
const RESULT = { HOLD: "On hold", PASS_OVER: "Passed over", NOTIFY: "Notice only", CONSOLIDATE: "Earlier signature used", NOT_NEEDED: "Not needed" } as const;

/** How the request would end, in one line. */
export function RouteOutcome({ route }: { route: RouteView }) {
  if (route.message) return null;
  return <p className="font-medium">{route.held ? "This request would be put on hold." : route.outcome === "APPROVED" ? "This request would end as approved." : route.outcome === "ACKNOWLEDGED" ? "This request would end as acknowledged, not approved." : "The employee would only be told."}</p>;
}

/** A worked-out route: who signs, in what capacity, and why. */
export function RouteSteps({ route }: { route: RouteView }) {
  if (route.message) return <div className="space-y-1 text-sm"><p role="alert" className="text-destructive">{route.message}</p>{route.why ? <p className="text-muted-foreground">{route.why}</p> : null}</div>;
  return (
    <div className="space-y-3 text-sm" data-testid="route-steps">
      {route.workflow ? <p className="text-muted-foreground">{route.workflow}{route.version ? `, version ${route.version}` : ""}{route.why ? <span className="block">{route.why}</span> : null}</p> : null}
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
                  {o.capacity !== "PRIMARY" ? <Badge variant="info" className="h-auto max-w-full whitespace-normal">{o.capacityLabel}{o.onBehalfOf ? ` for ${o.onBehalfOf}` : ""}{o.reference ? ` · ${o.reference}` : ""}</Badge> : null}
                </p>
              ))}
              {s.note ? <p className="mt-1.5 text-muted-foreground">{s.note}</p> : null}
              {s.onward ? <p className="mt-1.5 text-muted-foreground">No answer in {s.onward.hours} hours: {s.onward.to ? `goes to ${s.onward.to}` : "nobody else can sign, so it stays where it is"}.</p> : null}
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
      {route.conditions?.length ? (
        <section className="rounded-lg border border-border bg-card p-3" data-testid="route-conditions">
          <h3 className="font-medium">Conditions checked</h3>
          <ul className="mt-1.5 space-y-1.5">{route.conditions.map((c, i) => <li key={i}><span className="flex flex-wrap items-center gap-2"><Badge variant={c.met ? "success" : "secondary"}>{c.met ? "Met" : "Not met"}</Badge><span>{c.about}</span></span><span className="block text-muted-foreground">Only when {c.text}. Here: {c.here}.</span></li>)}</ul>
        </section>
      ) : null}
    </div>
  );
}
