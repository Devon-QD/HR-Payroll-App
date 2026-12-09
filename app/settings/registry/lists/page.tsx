import type { Metadata } from "next";

import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { CategoryForm, DestinationForm, SuggestedListButton } from "@/src/modules/registry/components/settings-forms";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "Authorities and categories" };
export const dynamic = "force-dynamic";

export default async function RegistryListsPage() {
  const viewer = await requireRegistrySettingsViewer("manage");
  const organizationId = viewer.organizationId;
  const [destinations, categories] = await Promise.all([
    prisma.registryDestination.findMany({ where: { organizationId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.registryCategory.findMany({ where: { organizationId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  return (
    <PageShell size="lg">
      <PageHeader
        title="Authorities and categories"
        description="Authorities are the bodies papers go to and the bodies that issue external references (Executive Council, Board, a ministry…). Each authority's numbers are kept apart, so the same number from two authorities is never a duplicate. Switch an entry off rather than deleting it: earlier references keep it."
      />
      <div className="space-y-5">
        <CalmCard title="Authorities" meta={<SuggestedListButton list="destinations" label="Add suggested" />}>
          <div className="space-y-3">
            {destinations.map((destination) => (
              <DestinationForm
                key={destination.id}
                value={{
                  id: destination.id,
                  name: destination.name,
                  code: destination.code,
                  description: destination.description ?? "",
                  isActive: destination.isActive,
                  kind: destination.kind,
                  normalization: destination.normalization,
                }}
              />
            ))}
            <div className="border-t border-border pt-3">
              <DestinationForm />
            </div>
          </div>
        </CalmCard>
        <CalmCard title="Categories" meta={<SuggestedListButton list="categories" label="Add suggested" />}>
          <div className="space-y-3">
            {categories.map((category) => (
              <CategoryForm key={category.id} value={{ id: category.id, name: category.name, isActive: category.isActive }} />
            ))}
            <div className="border-t border-border pt-3">
              <CategoryForm />
            </div>
          </div>
        </CalmCard>
      </div>
    </PageShell>
  );
}
