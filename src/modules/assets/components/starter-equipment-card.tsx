import { Laptop } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import type { KeptForPerson } from "@/src/modules/assets/data/get-set-aside";

/**
 * On a starter's Joining and leaving tab: equipment kept for them, where to
 * find more, and (with Issue stock) giving them consumables.
 */
export function StarterEquipmentCard({ employeeId, kept, canIssueStock }: { employeeId: string; kept: KeptForPerson[]; canIssueStock: boolean }) {
  return (
    <CalmCard icon={Laptop} title="Equipment for their start" id="starter-equipment">
      <div className="space-y-3 text-sm" data-testid="starter-equipment">
        {kept.length === 0 ? (
          <p className="text-muted-foreground">Nothing is set aside for them yet. Open an available asset and use &ldquo;Set aside for a starter&rdquo;.</p>
        ) : (
          <ul className="divide-y divide-border">
            {kept.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2 first:pt-0">
                <span className="min-w-0">
                  <Link href={`/assets/${a.id}`} className="font-medium underline-offset-2 hover:underline">
                    {a.assetNumber}
                  </Link>
                  <span className="text-muted-foreground"> · {a.label}</span>
                </span>
                {a.status === "AVAILABLE" ? (
                  <Link href={`/assets/${a.id}`} className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline">
                    Assign to them
                  </Link>
                ) : (
                  <Badge variant="warning" className="shrink-0">
                    No longer available
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
          <Link href="/assets?status=AVAILABLE" className="text-primary underline-offset-2 hover:underline">
            Find equipment to set aside
          </Link>
          {canIssueStock ? (
            <Link href={`/assets/inventory/issue?employee=${employeeId}`} className="text-primary underline-offset-2 hover:underline">
              Issue stock to them
            </Link>
          ) : null}
        </div>
      </div>
    </CalmCard>
  );
}
