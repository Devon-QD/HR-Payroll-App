import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { IMPACT_LABEL, IMPACT_STATE_LABEL, type ImpactRow, type ImpactState } from "@/src/modules/hr/lib/job-change";

const TONE: Record<ImpactState, "destructive" | "warning" | "outline" | "secondary"> = { RISK: "destructive", UNKNOWN: "destructive", HAND: "warning", AUTO: "secondary", SAME: "outline" };

function Row({ row }: { row: ImpactRow }) {
  return (
    <li className="space-y-1 py-3 text-sm" data-area={row.area} data-state={row.state}>
      <p className="flex flex-wrap items-center gap-2 font-medium">{IMPACT_LABEL[row.area]} <Badge variant={TONE[row.state]}>{IMPACT_STATE_LABEL[row.state]}</Badge></p>
      <p className="text-muted-foreground">
        {row.text}
        {row.href && row.link ? <> <Link href={row.href} className="font-medium text-foreground underline underline-offset-4">{row.link}</Link></> : null}
      </p>
      {row.lines.length ? <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">{row.lines.map((line, i) => <li key={i} className="break-words">{line}</li>)}</ul> : null}
    </li>
  );
}

/** What a change of position touches: what needs a person first, the unchanged areas folded away. */
export function ImpactList({ rows }: { rows: ImpactRow[] }) {
  const same = rows.filter((r) => r.state === "SAME"), rest = rows.filter((r) => r.state !== "SAME");
  return (
    <div data-testid="job-change-impact">
      {rest.length ? <ul className="divide-y divide-border">{rest.map((row) => <Row key={row.area} row={row} />)}</ul> : <p className="py-3 text-sm">Nothing else changes.</p>}
      {same.length ? (
        <details className="border-t border-border pt-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Stays as it is: {same.map((r) => IMPACT_LABEL[r.area].toLowerCase()).join(", ")}</summary>
          <ul className="divide-y divide-border">{same.map((row) => <Row key={row.area} row={row} />)}</ul>
        </details>
      ) : null}
    </div>
  );
}
