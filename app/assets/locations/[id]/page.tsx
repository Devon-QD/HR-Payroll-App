import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import {
  AddAliasForm,
  LocationActiveForm,
  MergeLocationForm,
  PlaceLocationForm,
  RemoveAliasButton,
  RenameLocationForm,
} from "@/src/modules/assets/components/asset-location-forms";
import {
  getLocationDetail,
  getLocationMergePreview,
  getLocationOptions,
  loadLocationCatalogue,
} from "@/src/modules/assets/data/get-locations";
import { LOCATION_KIND_LABELS, isLocationKind, locationSubtree } from "@/src/modules/assets/lib/location-tree";
import { ResourceHistory } from "@/src/modules/assets/components/resource-history";
import { getResourceHistory, listSuppliesKept } from "@/src/modules/assets/data/get-resource-history";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

export const metadata: Metadata = {
  title: "Location",
};

export const dynamic = "force-dynamic";

/**
 * One location: its path, names over time, other names, what is inside it
 * and the assets there (within the viewer's asset access). Location QR labels
 * open this page; a merged duplicate's label lands on the record kept.
 */
export default async function LocationPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAssetAccess("view");
  const { id } = await params;
  const found = await getLocationDetail(access.organizationId, id, access);
  if (!found) notFound();
  const { detail, redirectedFrom } = found;
  const { node } = detail;
  const canManage = access.canEverywhere("manage_locations") && node.status !== "ARCHIVED";

  const stock = await getStockAccess();
  const inside = [...locationSubtree(node.id, (await loadLocationCatalogue(access.organizationId)).nodes)];
  const [history, supplies] = await Promise.all([
    getResourceHistory(access.organizationId, { locationIds: inside }, { assets: access.where("view"), stock: stock?.within("inventory.view") }),
    stock ? listSuppliesKept(access.organizationId, inside, stock.within("inventory.view")) : Promise.resolve([]),
  ]);

  const [options, preview] = canManage
    ? await Promise.all([
        getLocationOptions(access.organizationId),
        getLocationMergePreview(access.organizationId, node.id),
      ])
    : [[], null];
  const previewText = preview
    ? `Merging moves ${preview.assets} asset(s), ${preview.assignments} custody record(s), ${preview.children} place(s) inside it, ${preview.grants} access grant(s), ${preview.workLocations} work location(s), ${preview.campaigns} verification campaign(s), and ${preview.announcements + preview.policies} announcement or policy audience(s) to the record kept. This record is archived and its link and label lead to the record kept.`
    : "";
  const kindLabel = node.kind && isLocationKind(node.kind) ? LOCATION_KIND_LABELS[node.kind] : "Not classified";

  return (
    <PageShell size="lg">
      <PageHeader
        title={node.name}
        description={`${detail.path} · ${node.code} · ${kindLabel}${node.status === "INACTIVE" ? " · retired" : ""}`}
      />

      {redirectedFrom ? (
        <p role="status" className="mt-4 rounded-md border border-border/70 bg-muted/40 p-3 text-sm">
          {redirectedFrom.name} ({redirectedFrom.code}) was merged into this location. Its links and labels open
          here.
        </p>
      ) : null}

      <div className="mt-4 flex gap-3 text-sm">
        {node.status === "ACTIVE" && (access.can("edit") || access.can("verify")) ? (
          <Link href={`/assets/locations/${node.id}/check`} className="font-medium text-primary underline">
            Check this place
          </Link>
        ) : null}
        <Link href={`/assets/locations/${node.id}/label/print`} className="underline">
          Print QR label
        </Link>
        <Link href="/assets/locations" className="underline">
          All locations
        </Link>
      </div>

      <section className="mt-6 grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Names over time</h2>
          {detail.names.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Called {node.name} since it was recorded ({formatDisplayDate(detail.createdAt)}).
            </p>
          ) : (
            <ul className="text-sm">
              {[...detail.names].reverse().map((n) => (
                <li key={n.id}>
                  {n.name}{" "}
                  <span className="text-xs text-muted-foreground">
                    {formatDisplayDate(n.effectiveFrom)} – {n.effectiveUntil ? formatDisplayDate(n.effectiveUntil) : "now"}
                    {n.reason ? ` · ${n.reason}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <h2 className="pt-3 text-sm font-semibold">Other names</h2>
          {detail.aliases.length === 0 ? (
            <p className="text-sm text-muted-foreground">None.</p>
          ) : (
            <ul className="text-sm">
              {detail.aliases.map((a) => (
                <li key={a.id} className="flex items-center gap-2">
                  {a.alias}
                  {canManage ? <RemoveAliasButton aliasId={a.id} /> : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? <AddAliasForm id={node.id} /> : null}
          {detail.mergedFrom.length > 0 ? (
            <p className="pt-2 text-xs text-muted-foreground">
              Merged into this record: {detail.mergedFrom.map((m) => `${m.name} (${m.code})`).join(", ")}
            </p>
          ) : null}
        </div>

        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Inside</h2>
          {detail.children.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing recorded inside it.</p>
          ) : (
            <ul className="text-sm">
              {detail.children.map((c) => (
                <li key={c.id}>
                  <Link href={`/assets/locations/${c.id}`} className="hover:underline">
                    {c.name}
                  </Link>
                  <span className="text-xs text-muted-foreground">
                    {c.kind && isLocationKind(c.kind) ? ` · ${LOCATION_KIND_LABELS[c.kind]}` : ""}
                    {c.status !== "ACTIVE" ? " · retired" : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <h2 className="pt-3 text-sm font-semibold">Assets here and inside</h2>
          {detail.assets.length === 0 ? (
            <p className="text-sm text-muted-foreground">None that you can see.</p>
          ) : (
            <ul className="text-sm" data-testid="location-assets">
              {detail.assets.map((a) => (
                <li key={a.id}>
                  <Link href={`/assets/${a.id}`} className="font-medium hover:underline">
                    {a.assetNumber}
                  </Link>{" "}
                  {a.label}
                  {a.locationPath !== detail.path ? (
                    <span className="text-xs text-muted-foreground"> · {a.locationPath}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {supplies.length > 0 ? (
            <>
              <h2 className="pt-3 text-sm font-semibold">Supplies kept here and inside</h2>
              <ul className="text-sm" data-testid="location-supplies">
                {supplies.map((s) => (
                  <li key={`${s.id}-${s.place}`}>
                    <Link href={`/assets/inventory/items/${s.id}`} className="font-medium hover:underline">
                      {s.name}
                    </Link>{" "}
                    {s.quantity}
                    {s.place !== node.name ? <span className="text-xs text-muted-foreground"> · {s.place}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      </section>

      <ResourceHistory events={history.events} more={history.more} empty="Nothing has come or gone yet." className="mt-8" />

      {canManage ? (
        <section className="mt-10 space-y-6">
          <details className="rounded-lg border border-border/70 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Rename</summary>
            <div className="mt-3">
              <RenameLocationForm id={node.id} name={node.name} />
            </div>
          </details>
          <details className="rounded-lg border border-border/70 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Kind and where it sits</summary>
            <div className="mt-3">
              <PlaceLocationForm id={node.id} parentId={node.parentId} kind={node.kind} options={options} />
            </div>
          </details>
          <details className="rounded-lg border border-border/70 p-4">
            <summary className="cursor-pointer text-sm font-semibold">
              {node.status === "ACTIVE" ? "Retire" : "Bring back"}
            </summary>
            <div className="mt-3">
              <LocationActiveForm id={node.id} active={node.status === "ACTIVE"} />
            </div>
          </details>
          <details className="rounded-lg border border-border/70 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Merge a duplicate</summary>
            <div className="mt-3">
              <MergeLocationForm id={node.id} options={options} preview={previewText} />
            </div>
          </details>
          <details className="rounded-lg border border-destructive/30 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Delete</summary>
            <div className="mt-3 space-y-2">
              <p className="text-sm text-muted-foreground">Removes a location added by mistake. One with history (custody, inside locations, merges) is retired instead.</p>
              <RemoveRecordButton kind="location" id={node.id} name={node.name} redirectTo="/assets/locations" />
            </div>
          </details>
        </section>
      ) : null}
    </PageShell>
  );
}
