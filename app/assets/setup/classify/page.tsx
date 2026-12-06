import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { AssetSectionTabs, AssetSetupTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import {
  CategorySectionForm,
  DepartmentSectionForm,
  LocationClassifyForm,
} from "@/src/modules/assets/components/classify-forms";
import { CLASSIFY_PAGE_SIZE, getClassificationOverview } from "@/src/modules/assets/data/get-classification";

export const metadata: Metadata = {
  title: "Classify records",
};

export const dynamic = "force-dynamic";

/**
 * Classification wizard (slice 1e): records made before the asset platform
 * get a configured category, a responsible department and, for locations, a
 * type and a place in the tree. Proposals are worked out each time; nothing
 * changes until an officer confirms, and a confirmation only fills fields
 * that are still empty. Officers see only the assets they may edit.
 */
export default async function ClassifyRecordsPage() {
  const access = await requireAssetAccess("edit");
  const overview = await getClassificationOverview(access);
  const more = (remaining: number) =>
    remaining > CLASSIFY_PAGE_SIZE ? ` Showing the first ${CLASSIFY_PAGE_SIZE}; the rest follow once these are done.` : "";

  return (
    <PageShell size="lg">
      <PageHeader
        title="Classify records"
        description="Confirm or correct the proposed category, department and location type for records made before categories, departments and the location tree existed. Nothing changes until you confirm, and nothing already set is replaced."
      />
      <AssetSectionTabs access={access} current="setup" />
      <AssetSetupTabs access={access} current="classify" />

      <section className="mt-8 space-y-3" data-testid="classify-category-section">
        <h2 className="text-sm font-semibold">
          Categories <span className="font-normal text-muted-foreground">· {overview.category.remaining} without one</span>
        </h2>
        {!overview.categoriesSetUp ? (
          <p className="text-sm text-muted-foreground">
            No categories are set up yet.{" "}
            <Link href="/assets/setup" className="underline">
              Set up groups and categories
            </Link>{" "}
            first.
          </p>
        ) : overview.category.remaining === 0 ? (
          <p className="text-sm text-muted-foreground">Every asset you can edit has a category.</p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              Only categories that match each asset&apos;s current built-in category are offered, so nothing entered is
              changed. To move an asset to a different kind of category, edit the asset.{more(overview.category.remaining)}
            </p>
            {overview.category.sections.map((section) => (
              <CategorySectionForm key={`${section.builtIn}|${section.proposal?.id ?? ""}`} section={section} />
            ))}
          </>
        )}
      </section>

      <section className="mt-10 space-y-3" data-testid="classify-department-section">
        <h2 className="text-sm font-semibold">
          Responsible departments{" "}
          <span className="font-normal text-muted-foreground">· {overview.department.remaining} without one</span>
        </h2>
        {overview.department.remaining === 0 ? (
          <p className="text-sm text-muted-foreground">Every asset you can edit has a responsible department.</p>
        ) : overview.department.options.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active departments yet.</p>
        ) : (
          <>
            {more(overview.department.remaining) ? (
              <p className="text-xs text-muted-foreground">{more(overview.department.remaining)}</p>
            ) : null}
            {overview.department.sections.map((section) => (
              <DepartmentSectionForm
                key={section.proposal?.id ?? "none"}
                section={section}
                options={overview.department.options}
              />
            ))}
          </>
        )}
      </section>

      {overview.location ? (
        <section className="mt-10 space-y-3" data-testid="classify-location-section">
          <h2 className="text-sm font-semibold">
            Locations{" "}
            <span className="font-normal text-muted-foreground">
              · {overview.location.remaining} without a type or a place in the tree
            </span>
          </h2>
          {overview.location.remaining === 0 ? (
            <p className="text-sm text-muted-foreground">Every active location has a type and a place.</p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Tick locations, then confirm the proposed types and, for the ones still at top level, choose the
                building or floor they are in. A location that already has a type or a place keeps it.
              </p>
              <LocationClassifyForm rows={overview.location.rows} parents={overview.location.parents} />
            </>
          )}
        </section>
      ) : null}
    </PageShell>
  );
}
