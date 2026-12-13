"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { PageAlert } from "@/src/components/ui/page-alert";
import { useChange } from "@/src/modules/governance/components/use-change";
import { addPersonToRun } from "@/src/modules/payroll/actions/manage-person-pay";
import type { LeftOutPerson } from "@/src/modules/payroll/lib/left-out";

/** Who this run will not pay, and why, so nobody is missed without being seen. */
export function LeftOutNotice({ people, runId, canAdd = false, upcoming = false }: { people: LeftOutPerson[]; runId?: string; canAdd?: boolean; upcoming?: boolean }) {
  const change = useChange();
  if (people.length === 0) return null;
  return (
    <PageAlert className="mt-4" severity="warning" title={`${people.length} ${people.length === 1 ? "person" : "people"} ${upcoming ? "will not be" : people.length === 1 ? "is not" : "are not"} on this run`} data-testid="pay-run-left-out">
      <ul className="space-y-1.5">
        {people.map((person) => (
          <li key={person.employeeId} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span><Link href={`/payroll/employees/${person.employeeId}`} className="font-medium text-foreground underline underline-offset-4">{person.name} ({person.number})</Link> · {person.reason}</span>
            {runId && canAdd && person.ready ? <Button type="button" size="sm" variant="outline" disabled={change.pending} onClick={() => change.run(() => addPersonToRun({ payRunId: runId, employeeId: person.employeeId }))}>Add to this run</Button> : null}
          </li>
        ))}
      </ul>
      {change.error ? <p role="alert" className="mt-2 text-destructive">{change.error}</p> : null}
    </PageAlert>
  );
}
