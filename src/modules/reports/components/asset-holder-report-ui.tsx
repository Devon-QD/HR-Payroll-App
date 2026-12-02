import Link from "next/link";

import { Button } from "@/components/ui/button";
import { BoardHolderChip } from "@/src/modules/assets/components/board-holder-chip";
import {
  ASSET_HOLDER_TYPE_OPTIONS,
  assetHolderAssetsHref,
  type AssetHolderType,
} from "@/src/modules/assets/lib/asset-holder";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import type { AssetReportPerson } from "@/src/modules/reports/data/get-asset-reports";

/** Holder name (linked to their assets), number and a Board chip when Board. */
export function AssetHolderCell({ person }: { person: AssetReportPerson }) {
  return (
    <>
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <Link href={assetHolderAssetsHref(person)} className="font-medium hover:underline">
          {employeeDisplayName(person)}
        </Link>
        <BoardHolderChip holder={person} />
      </span>
      <div className="mt-0.5 text-xs text-muted-foreground">{person.employeeNumber}</div>
    </>
  );
}

/**
 * "Holder type: All / Staff / Board" (default All). Keeps the report's other
 * query parameters.
 */
export function AssetHolderTypeFilter({
  basePath,
  current,
  params = {},
}: {
  basePath: string;
  current: AssetHolderType;
  params?: Record<string, string | null | undefined>;
}) {
  function hrefFor(value: AssetHolderType) {
    const search = new URLSearchParams();
    for (const [key, val] of Object.entries(params)) {
      if (val) search.set(key, val);
    }
    if (value !== "all") search.set("holderType", value);
    const query = search.toString();
    return query ? `${basePath}?${query}` : basePath;
  }

  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label="Holder type"
      data-testid="asset-holder-type-filter"
    >
      <span className="text-sm text-muted-foreground">Holder type</span>
      {ASSET_HOLDER_TYPE_OPTIONS.map((option) => (
        <Button
          key={option.value}
          nativeButton={false}
          size="sm"
          variant={current === option.value ? "default" : "outline"}
          aria-pressed={current === option.value}
          render={<Link href={hrefFor(option.value)} />}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}

export function holderTypeParam(holderType: AssetHolderType): string | undefined {
  return holderType === "all" ? undefined : holderType;
}
