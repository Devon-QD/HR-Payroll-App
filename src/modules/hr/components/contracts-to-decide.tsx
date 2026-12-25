import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import type { ContractDecision } from "@/src/modules/hr/lib/contract-decisions";

/** First on Contracts: who needs a decision, how late or how soon, and the button that makes it. */
export function ContractsToDecide({
  decisions,
  photos,
  canDecide,
}: {
  decisions: ContractDecision[];
  photos: ReadonlyMap<string, string>;
  /** Without it the button only opens the contract. */
  canDecide: boolean;
}) {
  if (decisions.length === 0) return null;
  return (
    <section aria-labelledby="contracts-to-decide" className="mb-5 overflow-hidden rounded-xl border bg-card shadow-card" data-testid="contracts-to-decide">
      <h2 id="contracts-to-decide" className="flex items-center gap-3 border-b px-4 py-3.5 text-base font-semibold text-heading sm:px-5">
        Need a decision
        <Badge variant="destructive">{decisions.length}</Badge>
      </h2>
      <ul className="divide-y">
        {decisions.map((decision, index) => (
          <li
            key={decision.key}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5 md:grid-cols-[minmax(0,2.2fr)_minmax(0,3.2fr)_minmax(0,2fr)_minmax(11rem,auto)]"
          >
            <span className="flex min-w-0 items-center gap-3">
              <PersonAvatar name={decision.employeeName} photoUrl={photos.get(decision.employeeId)} employeeId={decision.employeeId} size="small" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-heading">{decision.employeeName}</span>
                <span className="block truncate text-xs text-muted-foreground">{decision.positionTitle}</span>
              </span>
            </span>
            <span className="text-sm max-md:col-start-1 max-md:row-start-2">{decision.what}</span>
            <span className="text-sm max-md:col-start-2 max-md:row-start-1 max-md:text-right">
              <span className={cn("block font-semibold", decision.days < 0 ? "text-destructive" : "text-heading")}>{decision.when}</span>
              <span className="block text-xs text-muted-foreground">{decision.date}</span>
            </span>
            <span className="flex justify-end max-md:col-start-2 max-md:row-start-2">
              <Button
                size="sm"
                variant={index === 0 && canDecide ? "default" : "outline"}
                nativeButton={false}
                render={<Link href={decision.href} />}
                aria-label={`${canDecide ? decision.action : "Open"}: ${decision.employeeName}`}
              >
                {canDecide ? decision.action : "Open"}
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
