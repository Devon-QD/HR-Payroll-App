import Link from "@/src/components/app/link";
import { ChevronRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { assetStatusBadgeVariant } from "@/src/config/ui-colors";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { ASSET_GROUP_BY_LABELS, ASSET_GROUP_BYS, type AssetGroup, type AssetGroupBy } from "@/src/modules/assets/lib/register-groups";
import { AssetTypeIcon } from "@/src/modules/assets/lib/asset-type-icon";

/** The most rows one group draws; the rest are reached through its filter. */
export const GROUP_ROW_LIMIT = 200;

export type AssetGroupRow = {
  id: string;
  assetNumber: string;
  assetType: string;
  label: string;
  status: string;
  /** Who has it and where it is, without repeating the group. */
  detail: string;
};

/** List, or grouped by place, person or department. */
export function AssetShowBy({ current, hrefFor }: { current: AssetGroupBy | null; hrefFor: (by: AssetGroupBy | null) => string }) {
  const items = [{ by: null, label: "List" }, ...ASSET_GROUP_BYS.map((by) => ({ by, label: ASSET_GROUP_BY_LABELS[by] }))];
  return (
    <nav aria-label="Show assets by" className="inline-flex max-w-full overflow-x-auto rounded-lg border bg-card p-0.5" data-testid="asset-show-by">
      {items.map((item) => (
        <Link
          key={item.label}
          href={hrefFor(item.by)}
          aria-current={item.by === current ? "page" : undefined}
          className={cn(
            "inline-flex min-h-10 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap xl:min-h-8",
            item.by === current ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function AssetRegisterGroups({ groups, by, hrefFor }: { groups: AssetGroup<AssetGroupRow>[]; by: AssetGroupBy; hrefFor: (assetId: string) => string }) {
  const total = groups.reduce((sum, group) => sum + group.rows.length, 0);
  return (
    <div className="space-y-2" data-testid="asset-groups">
      <p className="text-sm text-muted-foreground">
        {`${total} asset${total === 1 ? "" : "s"} in ${groups.length} ${groups.length === 1 ? "group" : "groups"}, by ${ASSET_GROUP_BY_LABELS[by].toLowerCase()}`}
      </p>
      {groups.map((group) => (
        <details key={group.key} open={groups.length <= 3} className="group rounded-xl border border-border bg-card" data-testid="asset-group">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
            <span className="min-w-0 flex-1 font-medium break-words">{group.label}</span>
            <span className="text-sm font-semibold tabular-nums" data-testid="asset-group-count">
              {group.rows.length}
            </span>
          </summary>
          <ul className="divide-y divide-border border-t border-border">
            {group.rows.slice(0, GROUP_ROW_LIMIT).map((row) => (
              <li key={row.id}>
                <Link href={hrefFor(row.id)} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted">
                  <span className="nx-icon-badge size-8 shrink-0" data-tone="default" aria-hidden>
                    <AssetTypeIcon assetType={row.assetType as never} className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{row.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[row.assetNumber, row.detail].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Badge variant={assetStatusBadgeVariant(row.status as never)}>{labelAssetEnum(row.status)}</Badge>
                </Link>
              </li>
            ))}
            {group.rows.length > GROUP_ROW_LIMIT ? (
              <li className="px-4 py-2.5 text-sm text-muted-foreground">{`The first ${GROUP_ROW_LIMIT} are shown. Search or filter the list to find the rest.`}</li>
            ) : null}
          </ul>
        </details>
      ))}
    </div>
  );
}
