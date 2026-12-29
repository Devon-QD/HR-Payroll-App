import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { PlaceCheckForm } from "@/src/modules/assets/components/place-check-form";
import { loadLocationCatalogue } from "@/src/modules/assets/data/get-locations";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { locationPathLabel, locationSubtree, resolveLocationRedirect } from "@/src/modules/assets/lib/location-tree";

export const metadata: Metadata = { title: "Check a place" };
export const dynamic = "force-dynamic";

/** Tick or scan what is at a place. A larger, formal check stays in Verification. */
export default async function PlaceCheckPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAssetAccess("view");
  if (!access.can("edit") && !access.can("verify")) notFound();
  const { id: requested } = await params;
  const catalogue = await loadLocationCatalogue(access.organizationId);
  const id = resolveLocationRedirect(requested, catalogue.redirects);
  if (id !== requested) redirect(`/assets/locations/${id}/check`);
  const place = catalogue.nodes.find((node) => node.id === id && node.status === "ACTIVE");
  if (!place) notFound();

  const assets = await prisma.asset.findMany({
    where: {
      AND: [
        { organizationId: access.organizationId, archivedAt: null, status: { notIn: ["RETIRED", "LOST", "STOLEN"] }, locationId: { in: [...locationSubtree(id, catalogue.nodes)] } },
        access.where("view"),
        // Only what this person may change or verify can be ticked.
        { OR: [access.where("edit"), access.where("verify")] },
      ],
    },
    orderBy: { assetNumber: "asc" },
    take: 1000,
    select: {
      id: true,
      assetNumber: true,
      assetTag: true,
      serialNumber: true,
      manufacturer: true,
      modelName: true,
      locationId: true,
      assignedEmployee: { select: { firstName: true, lastName: true, preferredName: true } },
    },
  });

  return (
    <PageShell size="md">
      <PageHeader title={`Check ${place.name}`} description="Tick or scan what you can see. Anything you leave unticked is not changed." />
      <div className="mt-4">
        <PlaceCheckForm
          key={id}
          locationId={id}
          placeName={place.name}
          assets={assets.map((asset) => ({
            id: asset.id,
            assetNumber: asset.assetNumber,
            label: [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") || asset.assetNumber,
            codes: [asset.assetNumber, asset.assetTag, asset.serialNumber].filter((code): code is string => Boolean(code)),
            detail: [
              asset.assignedEmployee ? employeeDisplayName(asset.assignedEmployee) : null,
              asset.locationId !== id && asset.locationId ? locationPathLabel(asset.locationId, catalogue.nodes) : null,
            ]
              .filter(Boolean)
              .join(" · "),
          }))}
        />
      </div>
    </PageShell>
  );
}
