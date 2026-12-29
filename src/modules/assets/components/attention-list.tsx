import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { DecideButton } from "@/src/core/dashboard/decision-queue";
import type { AttentionItem, AttentionTone } from "@/src/modules/assets/lib/attention";
import { OrderWhy } from "@/src/modules/inventory/components/order-why";

const TONE: Record<AttentionTone, { label: string; variant: "destructive" | "warning" | "secondary" }> = {
  now: { label: "Now", variant: "destructive" },
  soon: { label: "Soon", variant: "warning" },
  later: { label: "Later", variant: "secondary" },
};

/** One row per thing waiting, each with the one button that deals with it. Inside a DecisionQueue. */
export function AttentionList({ items }: { items: readonly AttentionItem[] }) {
  return (
    <ul className="divide-y" data-testid="attention-list">
      {items.map((item) => (
        <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-kind={item.kind} data-tone={item.tone}>
          <Badge variant={TONE[item.tone].variant} className="w-14 justify-center">
            {TONE[item.tone].label}
          </Badge>
          <span className="min-w-0 flex-1 basis-48">
            {item.href ? (
              <Link href={item.href} className="block font-medium break-words text-heading underline-offset-4 hover:underline">
                {item.title}
              </Link>
            ) : (
              <span className="block font-medium break-words text-heading">{item.title}</span>
            )}
            <span className="block text-sm break-words text-muted-foreground">{item.detail}</span>
            {item.advice ? <OrderWhy advice={item.advice} /> : null}
          </span>
          {!item.action ? null : "decide" in item.action ? (
            <DecideButton id={item.action.decide} name={item.action.name} label={item.action.label} />
          ) : (
            <Button size="sm" variant="outline" className="max-md:h-10" nativeButton={false} aria-label={`${item.action.label}: ${item.title}`} render={<Link href={item.action.href} />}>
              {item.action.label}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
