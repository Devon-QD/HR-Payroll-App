import Link from "next/link";

import { cn } from "@/lib/utils";

export type SegmentLink = { key: string; label: string; count: number; href: string; active: boolean };

/** One choice out of a few, as links: the choice lives in the address. */
export function SegmentLinks({ label, items }: { label: string; items: SegmentLink[] }) {
  return (
    <nav aria-label={label} className="flex w-full gap-1 overflow-x-auto md:inline-flex md:w-auto md:max-w-full md:flex-wrap rounded-lg border border-border bg-muted/50 p-1">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          scroll={false}
          aria-current={item.active ? "true" : undefined}
          className={cn(
            "inline-flex min-h-10 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            item.active
              ? "border-border bg-card text-foreground shadow-xs"
              : "border-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground",
          )}
        >
          {item.label}
          <span className="text-xs tabular-nums">{item.count}</span>
        </Link>
      ))}
    </nav>
  );
}
