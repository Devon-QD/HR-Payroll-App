"use client";

import Link from "next/link";

import { cn } from "@/lib/utils";
import { UI_MOTION } from "@/src/config/ui-typography";
import { buildListFilterUrl } from "@/src/lib/list-filter-url";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import type { AssetRegisterSummary } from "@/src/modules/assets/data/get-asset-attention-metrics";
import { useAssetWorkspaceMode } from "@/src/modules/assets/components/asset-workspace-mode-toggle";

/**
 * Advanced-only category totals. Counts come from the register summary query.
 * Hidden in Standard mode. Renders nothing when no category has assets.
 */
export function AssetRegisterBreakdown({
  summary,
  filters,
}: {
  summary: AssetRegisterSummary;
  filters: {
    query?: string;
    status?: string;
    assetType?: string;
    category?: string;
    warranty?: string;
    loan?: string;
  };
}) {
  const { mode } = useAssetWorkspaceMode();
  if (mode !== "advanced" || summary.categoryCounts.length === 0) {
    return null;
  }

  return (
    <nav aria-label="Assets by category" className="flex flex-wrap gap-2">
      {summary.categoryCounts.map((row) => {
        const active = filters.category === row.category;
        return (
          <Link
            key={row.category}
            href={buildListFilterUrl("/assets", {
              query: filters.query,
              status: filters.status,
              assetType: filters.assetType,
              category: row.category,
              warranty: filters.warranty,
              loan: filters.loan,
            })}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md border border-border px-2.5 py-1 text-xs",
              UI_MOTION.control,
              active ? UI_MOTION.tabActive : UI_MOTION.tabIdle,
            )}
          >
            {labelAssetEnum(row.category)}
            <span className="ml-1.5 font-semibold tabular-nums">{row.count}</span>
          </Link>
        );
      })}
    </nav>
  );
}
