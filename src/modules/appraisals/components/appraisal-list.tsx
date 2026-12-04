import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { formatDisplayDate } from "@/src/lib/format";
import { AppraisalBandBadge, AppraisalStageBadge } from "@/src/modules/appraisals/components/appraisal-badges";
import type { AppraisalListItem } from "@/src/modules/appraisals/data/get-appraisals";
import { ACTION_LABEL, TODO_ACTIONS } from "@/src/modules/appraisals/lib/appraisal-flow";

/** A list of round appraisals with stage, who it waits on and the viewer's next step. */
export function AppraisalList({ items, empty, showEmployee = true, testId }: { items: AppraisalListItem[]; empty: string; showEmployee?: boolean; testId?: string }) {
  if (items.length === 0) return <HubEmptyState message={empty} />;
  return (
    <ul className="divide-y divide-border/70 rounded-xl border border-border bg-card" data-testid={testId}>
      {items.map((item) => {
        const next = item.myActions.find((a) => TODO_ACTIONS.includes(a));
        return (
          <li key={item.id}>
            <Link href={`/appraisals/${item.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/30" data-testid="appraisal-row">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">{showEmployee ? `${item.employeeName} · ${item.title}` : item.title}</p>
                <p className="text-xs text-muted-foreground">
                  {[showEmployee ? item.employeeNumber : null, item.department, item.supervisorName ? `Supervisor ${item.supervisorName}` : "No supervisor", item.dueDate ? `due ${formatDisplayDate(item.dueDate)}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="text-xs text-muted-foreground">{item.waitingOn}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {next ? <Badge variant="warning">{ACTION_LABEL[next]}</Badge> : null}
                {item.overall ? <AppraisalBandBadge overall={item.overall} /> : null}
                <AppraisalStageBadge stage={item.stage} />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
