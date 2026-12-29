import Link from "@/src/components/app/link";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";
import type { OnOrder } from "@/src/modules/inventory/lib/on-order";
import { formatDisplayDate } from "@/src/lib/format";

/** What is coming for an item, and on which order. */
export function OnOrderNote({ onOrder, unit, className }: { onOrder: OnOrder | null; unit: { name: string; plural: string | null }; className?: string }) {
  if (!onOrder) return null;
  return (
    <ul className={className} data-testid="on-order-note">
      {onOrder.orders.map((order, index) => (
        <li key={`${order.recordId}-${index}`} className="text-sm">
          {quantityLabel(order.left, unit)} {order.approved ? "on order" : "waiting for approval"},{" "}
          <Link href={order.approved ? `/assets/attention?view=orders&order=${order.recordId}` : `/registry/approvals/${order.recordId}`} className="font-medium text-primary underline-offset-4 hover:underline">
            {order.reference}
          </Link>
          {order.neededBy ? <span className="text-muted-foreground"> · needed by {formatDisplayDate(order.neededBy)}</span> : null}
        </li>
      ))}
    </ul>
  );
}
