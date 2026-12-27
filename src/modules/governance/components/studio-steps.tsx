"use client";

import { Bell, ChevronDown, FileText, Lock, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { selectorText } from "@/src/modules/governance/components/studio-stage-panel";
import type { StudioData } from "@/src/modules/governance/data/studio";
import { conditionText } from "@/src/modules/governance/lib/explain";
import { asLinear, type GraphIssue, testsIn } from "@/src/modules/governance/lib/graph";
import { arrange, insertOn, moveStage, newStage, removeStage } from "@/src/modules/governance/lib/graph-edit";
import { ACTION_LABEL, END, START, type Transition, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import type { RouteView } from "@/src/modules/governance/services/impact";

/** The route in words, one step under another, for a phone. A step opens its settings in place. */
export function StepSequence({ graph, data, route, stale, open, disabled, issues, onOpen, onChange, children }: { graph: WorkflowGraph; data: StudioData; route: RouteView | null; stale: boolean; open: string | null; disabled: boolean; issues: GraphIssue[]; onOpen: (key: string | null) => void; onChange: (g: WorkflowGraph) => void; /** Settings of the open step. */ children: React.ReactNode }) {
  const { spots } = arrange(graph);
  const line = asLinear(graph);
  const rows = Map.groupBy([...graph.stages].sort((a, b) => spots.get(a.key)!.row - spots.get(b.key)!.row || spots.get(a.key)!.column - spots.get(b.key)!.column), (s) => spots.get(s.key)!.row);
  const name = (key: string) => (key === START ? "the start" : key === END ? "the end" : (graph.stages.find((s) => s.key === key)?.name ?? key));
  const into = (key: string) => graph.transitions.filter((t) => t.to === key);
  const way = (t: Transition) => (t.otherwise ? "When no other way applies" : t.condition && testsIn(t.condition).length ? `If ${conditionText(t.condition, data.options.fields)}` : null);
  const add = (t: Transition | undefined, label: string) => (disabled || !t ? null : <div className="flex justify-center"><Button type="button" size="sm" variant="ghost" aria-label={label} onClick={() => { const s = newStage(graph); onChange(insertOn(graph, t, s)); onOpen(s.key); }}><Plus />Add a stage</Button></div>);
  let number = 0;
  return (
    <div className="space-y-2 text-sm" data-testid="step-sequence">
      <End icon={<FileText className="size-4" aria-hidden />} title="Employee submission" text="Sent in by the employee" />
      <ol className="space-y-2">
        {[...rows.values()].map((row) => (
          <li key={row[0]!.key} className="space-y-2">
            {line ? add(into(row[0]!.key)[0], `Add a stage before ${row[0]!.name}`) : null}
            {row.length > 1 ? <p className="text-xs font-medium text-muted-foreground">{row.some((s) => into(s.key).some((t) => way(t))) ? "The ways that apply" : "At the same time"}</p> : null}
            {row.map((s) => {
              number += 1;
              const r = route?.stages.find((x) => x.key === s.key), first = r?.officers[0], shown = open === s.key;
              const error = issues.find((i) => i.level === "error" && i.stageKey === s.key);
              const from = into(s.key), ways = from.flatMap((t) => { const text = way(t); return text ? [`${from.length > 1 || row.length > 1 ? `From ${name(t.from)}. ` : ""}${text}`] : []; });
              return (
                <div key={s.key} className={cn("rounded-xl border bg-card", shown ? "border-primary" : "border-border-strong", error && "border-destructive", row.length > 1 && "ml-4")}>
                  <div className="flex items-start gap-1 p-1">
                    <button type="button" aria-expanded={shown} onClick={() => onOpen(shown ? null : s.key)} className="flex min-w-0 flex-1 items-start gap-3 rounded-lg p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-tint font-semibold tabular-nums text-primary">{number}</span>
                      <span className={cn("min-w-0 flex-1 space-y-0.5", stale && "opacity-70")}>
                        <span className="block font-semibold">{s.name}</span>
                        <span className="block text-muted-foreground">{ACTION_LABEL[s.action]} · {s.action === "NOTIFY" ? ["The employee", ...(s.alsoTell ?? []).map((x) => selectorText(x, data.options))].join(", ") : (r && r.officers.length > 1 ? `${r.officers.length} officers` : first?.name) ?? selectorText(s.selector, data.options)}</span>
                        {first?.onBehalfOf ? <span className="block text-xs text-muted-foreground">Signs for {first.onBehalfOf}</span> : null}
                        {ways.map((text) => <span key={text} className="block text-xs text-muted-foreground">{text}</span>)}
                        {s.condition && testsIn(s.condition).length ? <span className="block text-xs text-muted-foreground">Only when {conditionText(s.condition, data.options.fields)}</span> : null}
                        {s.sendBackTo?.length ? <span className="block text-xs text-muted-foreground">May go back to {s.sendBackTo.map(name).join(", ")}</span> : null}
                        {s.escalateAfterHours ? <span className="block text-xs text-muted-foreground">Moves on after {s.escalateAfterHours} hours</span> : null}
                        {error ? <span className="block text-xs text-destructive">{error.message}</span> : null}
                        <span className="flex flex-wrap gap-1 empty:hidden">{r?.result === "HOLD" ? <Badge variant="warning">On hold</Badge> : null}{r?.result === "NOT_NEEDED" ? <Badge variant="outline">Not needed</Badge> : null}{s.mandatory ? null : <Badge variant="outline">Optional</Badge>}</span>
                      </span>
                      <ChevronDown className={cn("mt-1 size-4 shrink-0 text-muted-foreground transition-transform duration-hover", shown && "rotate-180")} aria-hidden />
                    </button>
                    {disabled ? null : <OverflowMenu label={`Actions for ${s.name}`} items={[...(line ? [{ key: "up", label: "Move up", disabled: line[0]!.key === s.key, onSelect: () => onChange(moveStage(graph, s.key, -1)) }, { key: "down", label: "Move down", disabled: line.at(-1)!.key === s.key, onSelect: () => onChange(moveStage(graph, s.key, 1)) }] : []), { key: "remove", label: "Remove", destructive: true, separatorBefore: line != null, onSelect: () => { if (shown) onOpen(null); onChange(removeStage(graph, s.key)); } }]} />}
                  </div>
                  {shown ? <div className="border-t border-border p-3">{children}</div> : null}
                </div>
              );
            })}
          </li>
        ))}
      </ol>
      {add(into(END)[0], "Add a stage before the end")}
      <End final icon={<Bell className="size-4" aria-hidden />} title="Employee notification" text="Sent automatically after the last stage" />
    </div>
  );
}

function End({ icon, title, text, final = false }: { icon: React.ReactNode; title: string; text: string; final?: boolean }) {
  return <div className={cn("flex items-center gap-3 rounded-xl border p-3", final ? "border-success/50 bg-success-bg" : "border-border-strong bg-muted")}><span className={cn("grid size-7 shrink-0 place-items-center rounded-full bg-card", final && "text-success")}>{icon}</span><span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="block text-xs text-muted-foreground">{text}</span></span>{final ? <Lock className="size-4 text-success" aria-label="Cannot be changed" /> : null}</div>;
}
