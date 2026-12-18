import { PackageMinus } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { SectionCard } from "@/src/components/record/record-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { IssueDrawer } from "@/src/modules/consumables/components/stock-drawers";
import { getStockFormOptions, loadMovements } from "@/src/modules/consumables/data/get-consumables";

/**
 * On a "Request supplies" help request (desk side): issue straight from the
 * request. The person who asked sees the issue in the request's timeline.
 */
export async function SuggestedSupplies({
  ticketId,
  requesterEmployeeId,
  requesterName,
  permissions,
}: {
  ticketId: string;
  requesterEmployeeId: string | null;
  requesterName: string;
  permissions: readonly string[];
}) {
  if (!permissions.includes("consumables.manage") || !(await isFeatureEnabled("assets"))) return null;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const [options, issued] = await Promise.all([
    getStockFormOptions(organizationId),
    loadMovements(organizationId, { ticketId }, 20),
  ]);
  return (
    <SectionCard icon={PackageMinus} title="Suggested action">
      <div className="space-y-3" data-testid="ticket-issue-supplies">
        <p className="text-sm text-muted-foreground">
          Issue what {requesterName} asked for from a store. Stock goes down, the use is recorded against them, and they see it here.
        </p>
        {issued.length ? (
          <ul className="space-y-1 text-sm">
            {issued.map((m) => (
              <li key={m.id} className="flex justify-between gap-2">
                <Link href={`/assets/consumables/${m.itemId}`} className="hover:underline">
                  {Math.abs(m.quantity)} × {m.itemName}
                </Link>
                <span className="text-xs text-muted-foreground">{formatDisplayDate(m.occurredAt)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <IssueDrawer
          options={options}
          defaults={{ target: requesterEmployeeId ? "PERSON" : "NONE", employeeId: requesterEmployeeId ?? undefined, ticketId }}
          trigger={
            <Button className="w-full">
              <PackageMinus />
              {issued.length ? "Issue more" : "Issue supplies"}
            </Button>
          }
        />
      </div>
    </SectionCard>
  );
}
