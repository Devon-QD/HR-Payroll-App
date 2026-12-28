import { Layers } from "lucide-react";

import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import type { AssetRegisterTab } from "@/src/modules/assets/data/get-asset-registers";
import { RegisterIcon } from "@/src/modules/assets/lib/register-icon";

/** One button per register, each a list of its own. Left out when there is only one to see. */
export function AssetRegisterSwitcher({
  tabs,
  currentId,
  allLabel,
}: {
  tabs: AssetRegisterTab[];
  currentId: string | null;
  allLabel: string;
}) {
  if (tabs.length < 2) return null;
  const items = [
    { id: null as string | null, code: null as string | null, name: allLabel, count: tabs.reduce((sum, tab) => sum + tab.count, 0) },
    ...tabs,
  ];
  return (
    <nav
      aria-label="Asset registers"
      data-testid="asset-registers"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
    >
      {items.map((item) => {
        const active = item.id === currentId;
        return (
          <Link
            key={item.id ?? "all"}
            href={item.id ? `/assets?register=${encodeURIComponent(item.id)}` : "/assets"}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border px-3.5 text-sm font-medium transition-colors",
              active ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground hover:bg-muted",
            )}
          >
            {item.id === null ? <Layers aria-hidden className="size-4" /> : <RegisterIcon code={item.code} className="size-4" />}
            {item.name}
            <span className={cn("tabular-nums", active ? undefined : "text-muted-foreground")}>{item.count}</span>
          </Link>
        );
      })}
    </nav>
  );
}
