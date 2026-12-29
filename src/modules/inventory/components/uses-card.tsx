import { PackageMinus } from "lucide-react";

import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { getUses } from "@/src/modules/inventory/data/get-uses";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";

const SHOWN = 6;

/** Supplies given to a person or for a machine in the last year: what, how often and when last. Nothing is drawn when there is none. */
export async function UsesCard({ of, className }: { of: { employeeId: string } | { assetId: string }; className?: string }) {
  const uses = await getUses(of);
  if (!uses || uses.rows.length === 0) return null;
  return (
    <div className={className} data-testid="uses-card">
      <CalmCard
        icon={PackageMinus}
        title={"employeeId" in of ? "Supplies they use" : "Supplies it uses"}
        meta={
          uses.reportHref ? (
            <Link href={uses.reportHref} className="text-xs font-medium text-primary underline-offset-2 hover:underline">
              Full report
            </Link>
          ) : null
        }
      >
        <ul className="divide-y divide-border">
          {uses.rows.slice(0, SHOWN).map((row) => (
            <li key={row.itemId} className="py-2 first:pt-0 last:pb-0">
              <span className="flex items-baseline justify-between gap-3">
                <Link href={`/assets/inventory/items/${row.itemId}`} className="min-w-0 truncate text-sm font-medium hover:underline">
                  {row.name}
                </Link>
                <span className="shrink-0 text-sm font-semibold tabular-nums">{quantityLabel(row.quantity, row.unit)}</span>
              </span>
              <span className="block text-xs text-muted-foreground">
                {[row.times === 1 ? "once" : `${row.times} times`, row.everyDays ? `about every ${row.everyDays} day${row.everyDays === 1 ? "" : "s"}` : null, `last ${formatDisplayDate(row.last)}`].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">{`Last 12 months${uses.rows.length > SHOWN ? `, ${uses.rows.length - SHOWN} more in the report` : ""}`}</p>
      </CalmCard>
    </div>
  );
}
