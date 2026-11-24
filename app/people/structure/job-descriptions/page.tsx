import type { Metadata } from "next";
import Link from "next/link";
import { FileText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  DirectoryListCard,
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
import { PageShell } from "@/src/components/layout/page-shell";
import { JobDescriptionImportForm } from "@/src/modules/hr/components/job-description-import-form";
import {
  DeleteAllJobDescriptionsButton,
  DeleteJobDescriptionButton,
} from "@/src/modules/hr/components/delete-job-descriptions-button";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { getJobDescriptionCatalog } from "@/src/modules/hr/data/get-job-descriptions";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { formatJobDescriptionOptionLabel } from "@/src/modules/hr/lib/attached-job-description";

export const metadata: Metadata = {
  title: "Job Descriptions",
};

export const dynamic = "force-dynamic";

export default async function JobDescriptionCatalogPage() {
  await requirePeopleManageAccess();
  const catalog = await getJobDescriptionCatalog();

  if (!catalog) {
    return null;
  }

  return (
    <PageShell size="lg">
      <PeoplePageHeader
        title="Job descriptions"
        description="Upload the Word files once. Attach any of them to an employee for the period of their contract."
        backHref="/people/structure"
        backLabel="Organization"
        actions={
          <DeleteAllJobDescriptionsButton versionCount={catalog.versionCount} />
        }
      />

      <HubMetricGrid columns={3}>
        <HubMetricTile
          label="In catalog"
          value={catalog.items.length}
          icon={FileText}
        />
        <HubMetricTile
          label="Active positions"
          value={catalog.positionCount}
          icon={FileText}
        />
        <HubMetricTile
          label="Positions without a JD"
          value={catalog.missingCount}
          icon={FileText}
          emphasize
        />
      </HubMetricGrid>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold tracking-wide uppercase">
          Bulk upload
        </h2>
        <JobDescriptionImportForm />
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold tracking-wide uppercase">
          Catalog
        </h2>
        {catalog.items.length === 0 ? (
          <HubEmptyState message="No job descriptions in the catalog yet. Upload the Word files above." />
        ) : (
          <div className="grid gap-3">
            {catalog.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-2 sm:flex-row sm:items-stretch"
              >
                <div className="min-w-0 flex-1">
                  <DirectoryListCard
                    href={`/people/structure/positions/${item.positionId}/job-descriptions/${item.id}`}
                    title={item.title}
                    subtitle={formatJobDescriptionOptionLabel(item)}
                    badges={
                      <Badge variant="outline">{item.departmentName}</Badge>
                    }
                  />
                </div>
                <div className="flex items-center sm:items-start sm:pt-3">
                  <DeleteJobDescriptionButton
                    jobDescriptionId={item.id}
                    title={item.title}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Missing a position?{" "}
          <Link
            href="/people/structure"
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Add it on Organization
          </Link>{" "}
          first, then upload that file again.
        </p>
      </section>
    </PageShell>
  );
}
