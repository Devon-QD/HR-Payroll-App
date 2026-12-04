import Link from "next/link";
import { AlertTriangle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate } from "@/src/lib/format";
import type { CaseRow } from "@/src/modules/cases/data/get-cases";
import { CASE_OUTCOME_LABEL, CASE_STAGE_LABEL, CASE_STAGE_TONE, CASE_TYPE_LABEL } from "@/src/modules/cases/lib/case-rules";

const BADGE = { info: "info", warning: "warning", success: "success", neutral: "secondary" } as const;

/** Compact case list; each row opens the case. */
export function CaseList({ cases, showEmployee, empty, testId }: { cases: CaseRow[]; showEmployee: boolean; empty: string; testId?: string }) {
  if (!cases.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" data-testid={testId}>
      {cases.map((item) => (
        <li key={item.id}>
          <Link href={`/cases/${item.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-3 py-2.5 transition-colors hover:bg-muted/50">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-heading">
                {showEmployee ? `${item.employeeName} · ` : ""}
                {item.summary}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {item.caseNumber} · {CASE_TYPE_LABEL[item.type]} · {item.category}
                {item.handlerName && showEmployee ? ` · ${item.handlerName}` : ""} · opened {formatDisplayDate(item.openedAt)}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {item.liveWarning ? (
                <Badge variant="warning">
                  <AlertTriangle aria-hidden />
                  Live warning
                </Badge>
              ) : null}
              {item.outcome && !item.liveWarning ? <Badge variant="outline">{CASE_OUTCOME_LABEL[item.outcome]}</Badge> : null}
              <Badge variant={BADGE[CASE_STAGE_TONE[item.stage]]}>{CASE_STAGE_LABEL[item.stage]}</Badge>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
