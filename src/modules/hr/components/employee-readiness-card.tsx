import Link from "next/link";
import { CircleAlert, CircleCheck, CircleDashed, Waypoints } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import {
  AREAS,
  isSettled,
  type LifecycleArea,
  type RequirementFact,
} from "@/src/core/lifecycle/requirements";

const AREA_LABEL: Record<LifecycleArea, string> = {
  EMPLOYMENT: "Employment",
  PLACEMENT: "Placement",
  LEAVE: "Leave",
  AUTHORITY: "Authority",
  PAYROLL: "Payroll",
  ASSETS: "Equipment",
  ACCESS: "Access",
  DOCUMENTS: "Documents",
  POLICIES: "Policies",
  PROBATION: "Probation",
};

const WAITING_ON: Record<NonNullable<RequirementFact["waitingOn"]>, string> = {
  EMPLOYEE: "the employee",
  HR: "HR",
  PAYROLL: "Payroll",
  ICT: "ICT",
  ADMINISTRATION: "Administration",
  SUPERVISOR: "their supervisor",
};

/** Holds something back, as opposed to being worth knowing. */
const blocks = (fact: RequirementFact) => !isSettled(fact) && fact.gates.length > 0;

/**
 * Where this person stands, as each module reports it now. Read-only: every
 * open line links to the screen that settles it.
 */
export function EmployeeReadinessCard({
  facts,
  leaving,
}: {
  facts: RequirementFact[];
  leaving: boolean;
}) {
  const open = facts.filter(blocks).length;
  return (
    <CalmCard
      icon={Waypoints}
      title={leaving ? "Where things stand as they leave" : "Where things stand"}
      meta={
        <span className="text-sm text-muted-foreground">
          {open === 0 ? "Nothing outstanding" : `${open} outstanding`}
        </span>
      }
    >
      <ul className="divide-y divide-border">
        {AREAS.flatMap((area) => facts.filter((fact) => fact.area === area)).map((fact) => {
          const blocking = blocks(fact);
          const settled = isSettled(fact);
          const Icon = settled ? CircleCheck : blocking ? CircleAlert : CircleDashed;
          return (
            <li key={fact.key} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5 text-sm">
              <Icon
                aria-hidden
                className={`mt-0.5 size-4 shrink-0 ${settled ? "text-success" : blocking ? "text-destructive" : "text-muted-foreground"}`}
              />
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-medium">
                  {fact.label}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">{AREA_LABEL[fact.area]}</span>
                  <span className="sr-only">
                    {settled ? " (done)" : blocking ? " (outstanding)" : " (for information)"}
                  </span>
                </p>
                {fact.reason ? <p className="text-muted-foreground">{fact.reason}</p> : null}
                {!settled && fact.waitingOn ? (
                  <p className="text-xs text-muted-foreground">Waiting on {WAITING_ON[fact.waitingOn]}</p>
                ) : null}
              </div>
              {!settled && fact.href ? (
                <Link href={fact.href} className="nx-calm-card-action" aria-label={`Open ${fact.label}`}>
                  Open
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
    </CalmCard>
  );
}
