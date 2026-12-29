import Link from "@/src/components/app/link";
import type { OrderAdvice } from "@/src/modules/inventory/lib/order-suggestion";

/** The sum behind an order amount, folded away on lists. An old count is said straight out, with the way to fix it. */
export function OrderWhy({ advice, open = false, className }: { advice: Pick<OrderAdvice, "why" | "countFirst"> | null | undefined; open?: boolean; className?: string }) {
  if (!advice || advice.why.length === 0) return null;
  const why = advice.countFirst ? advice.why.slice(0, -1) : advice.why;
  return (
    <div className={className} data-testid="order-why">
      {advice.countFirst ? (
        <p className="text-xs text-warning-ink">
          {advice.why.at(-1)}{" "}
          <Link href="/assets/inventory/stocktakes/quick" className="font-medium underline underline-offset-2">
            Quick count
          </Link>
        </p>
      ) : null}
      {why.length > 0 ? (
        <details open={open || undefined} className="text-xs text-muted-foreground">
          <summary className="cursor-pointer py-1 font-medium text-primary">How this was worked out</summary>
          <ul className="space-y-0.5">
            {why.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
