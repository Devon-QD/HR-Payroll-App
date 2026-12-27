import Link from "next/link";

import { formatDisplayDate } from "@/src/lib/format";
import type { LineHistoryRow } from "@/src/modules/governance/data/change-sets";
import type { Workspace } from "@/src/modules/governance/data/workspace";
import { changeSetHref } from "@/src/modules/governance/lib/change-set";

/** Who the position reported to before, and what is planned next. */
export function LineHistory({ rows, planned, canManage }: { /** Null while it loads. */ rows: LineHistoryRow[] | null; planned: Workspace["planned"]; canManage: boolean }) {
  const link = (id: string, title: string) => (canManage ? <Link href={changeSetHref(id)} className="font-medium text-primary underline-offset-2 hover:underline">{title}</Link> : <span className="font-medium">{title}</span>);
  return (
    <section className="space-y-2 border-t border-border pt-4 text-sm" data-testid="line-history">
      <h3 className="font-semibold text-heading">Reporting history</h3>
      {planned.map((p) => <p key={p.id}>Changes on {formatDisplayDate(p.on)} with {link(p.id, p.title)}.</p>)}
      {rows === null ? <p className="text-muted-foreground">Loading…</p> : rows.length === 0 ? <p className="text-muted-foreground">No changes recorded.</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {rows.map((r, i) => (
            <li key={i} className="px-3 py-2">
              <p>{r.who ? <span className="font-medium">{r.who}: </span> : null}{r.reportedTo}</p>
              <p className="text-xs text-muted-foreground">{r.from ? `${formatDisplayDate(r.from)} to ${formatDisplayDate(r.until)}` : `Until ${formatDisplayDate(r.until)}`}{r.changeSet ? <> · {link(r.changeSet.id, r.changeSet.title)}</> : null}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
