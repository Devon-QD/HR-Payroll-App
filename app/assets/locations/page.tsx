import type { Metadata } from "next";
import Link from "next/link";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { NewLocationForm } from "@/src/modules/assets/components/asset-location-forms";
import { getLocationDirectory, getLocationOptions } from "@/src/modules/assets/data/get-locations";
import { LOCATION_KIND_LABELS, isLocationKind } from "@/src/modules/assets/lib/location-tree";

export const metadata: Metadata = {
  title: "Locations",
};

export const dynamic = "force-dynamic";

/**
 * The physical location tree. Anyone who can see assets can browse it and
 * search by current, former or other names; adding and changing places
 * needs organisation-wide manage_locations (assets.manage today).
 */
export default async function LocationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const access = await requireAssetAccess("view");
  const { q = "" } = await searchParams;
  const canManage = access.canEverywhere("manage_locations");
  const [rows, options] = await Promise.all([
    getLocationDirectory(access.organizationId, q, canManage),
    canManage ? getLocationOptions(access.organizationId) : Promise.resolve([]),
  ]);

  return (
    <PageShell size="lg">
      <PageHeader
        title="Locations"
        description="Sites, buildings, floors and rooms. Renaming a room keeps its history and its QR label; a new building gets new locations."
      />
      <AssetSectionTabs access={access} current="locations" />

      <form className="mt-6 flex max-w-md gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder="Search names, former names, other names, codes" aria-label="Search locations" />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>

      <section className="mt-6">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{q ? "No location matches." : "No locations yet."}</p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-lg border border-border/70" data-testid="location-tree">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2"
                style={{ paddingLeft: `${1 + Math.min(row.depth, 6) * 1.25}rem` }}
              >
                <span>
                  <Link href={`/assets/locations/${row.id}`} className="font-medium hover:underline">
                    {row.name}
                  </Link>{" "}
                  <span className="text-xs text-muted-foreground">
                    {row.code}
                    {row.kind && isLocationKind(row.kind) ? ` · ${LOCATION_KIND_LABELS[row.kind]}` : " · not classified"}
                    {row.status === "INACTIVE" ? " · retired" : ""}
                    {row.mergedInto ? ` · merged into ${row.mergedInto.path}` : ""}
                  </span>
                  {row.formerNames.length > 0 ? (
                    <span className="block text-xs text-muted-foreground">Formerly {row.formerNames.join(", ")}</span>
                  ) : null}
                  {row.aliases.length > 0 ? (
                    <span className="block text-xs text-muted-foreground">Also called {row.aliases.join(", ")}</span>
                  ) : null}
                </span>
                {canManage ? (
                  <span className="text-xs text-muted-foreground">
                    {row.assetCount} asset{row.assetCount === 1 ? "" : "s"}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canManage ? (
        <section className="mt-8 rounded-lg border border-border/70 p-4">
          <h2 className="mb-3 text-sm font-semibold">Add a location</h2>
          <NewLocationForm options={options} />
        </section>
      ) : null}
    </PageShell>
  );
}
