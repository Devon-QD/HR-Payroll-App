import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, List, MapPin, Plus, Printer, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import {
  AssetListPanelLayout,
  AssetPickList,
  AssetPickRow,
  AssetSidePanel,
  PanelFacts,
  Pill,
  withParams,
} from "@/src/modules/assets/components/asset-list-panel";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { NewLocationForm } from "@/src/modules/assets/components/asset-location-forms";
import { getLocationDirectory, getLocationOptions } from "@/src/modules/assets/data/get-locations";
import { LOCATION_KIND_LABELS, isLocationKind } from "@/src/modules/assets/lib/location-tree";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";

export const metadata: Metadata = {
  title: "Locations",
};

export const dynamic = "force-dynamic";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The physical location tree. Anyone who can see assets can browse it and
 * search by current, former or other names; adding and changing places
 * needs organisation-wide manage_locations (assets.manage today). A picked
 * location opens in the side panel; its full record keeps the changes.
 */
export default async function LocationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; selected?: string; add?: string }>;
}) {
  const access = await requireAssetAccess("view");
  const { q = "", selected, add } = await searchParams;
  const canManage = access.canEverywhere("manage_locations");
  const [rows, options] = await Promise.all([
    getLocationDirectory(access.organizationId, q, canManage),
    canManage ? getLocationOptions(access.organizationId) : Promise.resolve([]),
  ]);
  const picked = add ? null : (rows.find((row) => row.id === selected) ?? null);
  const listHref = withParams("/assets/locations", { q });
  const needsType = rows.filter((row) => !row.kind && row.status === "ACTIVE" && !row.mergedInto).length;

  const panel = picked ? (
    <AssetSidePanel
      label="Location details"
      testId="location-panel"
      eyebrow={picked.path.split(" › ").slice(0, -1).join(" › ") || "Top level"}
      title={picked.name}
      closeHref={listHref}
    >
      <PanelFacts
        items={[
          ["Type", picked.kind && isLocationKind(picked.kind) ? LOCATION_KIND_LABELS[picked.kind] : <Pill tone="warning">Needs a type</Pill>],
          ["Code", <span key="code" className="font-mono text-xs">{picked.code}</span>],
          ...(canManage ? ([["Assets here", plural(picked.assetCount, "asset")]] as Array<[string, string]>) : []),
          ["Former names", picked.formerNames.length > 0 ? picked.formerNames.join(", ") : "None"],
          ["Other names", picked.aliases.length > 0 ? picked.aliases.join(", ") : "None"],
          ...(picked.status !== "ACTIVE" ? ([["Status", picked.mergedInto ? `Merged into ${picked.mergedInto.path}` : "Retired"]] as Array<[string, string]>) : []),
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <Button nativeButton={false} render={<Link href={`/assets/locations/${picked.id}`} />}>
          <ExternalLink />
          {canManage ? "Open to rename, move or merge" : "Open full record"}
        </Button>
        <Button variant="outline" nativeButton={false} render={<Link href={`/assets?location=${picked.id}`} />}>
          <List />
          Assets here
        </Button>
        <Button variant="outline" nativeButton={false} render={<Link href={`/assets/locations/${picked.id}/label/print`} />}>
          <Printer />
          Print QR label
        </Button>
      </div>
    </AssetSidePanel>
  ) : canManage ? (
    <AssetSidePanel
      label="Add a location"
      testId="location-panel"
      eyebrow="New"
      title="Add a location"
      closeHref={add ? listHref : undefined}
    >
      <NewLocationForm options={options} />
    </AssetSidePanel>
  ) : (
    <AssetSidePanel label="Location details" testId="location-panel" title="Pick a location">
      <p className="text-sm text-muted-foreground">
        Pick a location to see its type, former names and the assets kept there.
      </p>
    </AssetSidePanel>
  );

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Resources"
        description="Sites, buildings, floors and rooms. Renaming a room keeps its history and its QR label."
        icon={MapPin}
        actions={
          canManage ? (
            <PageActionsEnd>
              <Button nativeButton={false} render={<Link href={withParams("/assets/locations", { q, add: "1" })} />}>
                <Plus />
                Add location
              </Button>
            </PageActionsEnd>
          ) : undefined
        }
      />
      <AssetSectionTabs access={access} current="locations" />

      <AssetListPanelLayout
        panelFirst={Boolean(picked)}
        list={
          <section aria-label="Location tree" className="space-y-3">
            <form className="flex gap-2" role="search">
              <div className="relative flex-1">
                <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  name="q"
                  defaultValue={q}
                  placeholder="Search names, former names, other names, codes"
                  aria-label="Search locations"
                  className="pl-9"
                />
              </div>
              <Button type="submit" variant="outline">
                Search
              </Button>
            </form>
            {needsType > 0 && canManage ? (
              <p className="text-sm text-warning-ink">
                {plural(needsType, "location")} need{needsType === 1 ? "s" : ""} a type.{" "}
                <Link href="/assets/setup/classify?step=locations" className="font-medium underline underline-offset-2">
                  Classify records
                </Link>
              </p>
            ) : null}
            {rows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                {q ? "No location matches." : "No locations yet."}
              </p>
            ) : (
              <AssetPickList label="Locations" testId="location-tree">
                {rows.map((row) => (
                  <AssetPickRow
                    key={row.id}
                    href={withParams("/assets/locations", { q, selected: row.id })}
                    selected={row.id === picked?.id}
                    depth={row.depth}
                    end={canManage ? plural(row.assetCount, "asset") : undefined}
                  >
                    <span className={row.depth === 0 ? "font-semibold" : "font-medium"}>{row.name}</span>
                    {row.kind && isLocationKind(row.kind) ? (
                      <Pill>{LOCATION_KIND_LABELS[row.kind]}</Pill>
                    ) : row.status === "ACTIVE" ? (
                      <Pill tone="warning">Needs a type</Pill>
                    ) : null}
                    {row.mergedInto ? <Pill>Merged</Pill> : row.status !== "ACTIVE" ? <Pill>Retired</Pill> : null}
                    {row.formerNames.length > 0 ? (
                      <span className="w-full text-xs text-muted-foreground">Formerly {row.formerNames.join(", ")}</span>
                    ) : null}
                  </AssetPickRow>
                ))}
              </AssetPickList>
            )}
          </section>
        }
        panel={panel}
      />
    </PageShell>
  );
}
