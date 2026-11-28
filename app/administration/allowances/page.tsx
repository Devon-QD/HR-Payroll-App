import Link from "next/link";
import type { Metadata } from "next";
import { WalletCards } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { CreateAllowanceCategoryButton } from "@/src/modules/admin/components/create-allowance-category-button";
import { getAllowanceCategoryList } from "@/src/modules/admin/data/get-allowance-categories";

export const metadata: Metadata = {
  title: "Allowance Categories",
};

export const dynamic = "force-dynamic";

export default async function AllowanceCategoriesPage() {
  const categories = await getAllowanceCategoryList();

  return (
    <SettingsSectionChrome
        title="Allowance Categories"
        description="Manage the allowance categories available during employment contract entry."
        actions={<CreateAllowanceCategoryButton />}
    >
      <HubMetricGrid columns={3}>
        <HubMetricTile
          label="Categories"
          value={categories.length}
          icon={WalletCards}
        />
        <HubMetricTile
          label="Active"
          value={categories.filter((category) => category.isActive).length}
          icon={WalletCards}
        />
        <HubMetricTile
          label="Taxable defaults"
          value={
            categories.filter((category) => category.isTaxableDefault).length
          }
          icon={WalletCards}
        />
      </HubMetricGrid>

      <p className="text-xs text-muted-foreground">
        Contract gratuity is based on base salary only. Allowances never enter
        the gratuity calculation.
      </p>

      <section>
        <div className="mb-4 flex items-center gap-2">
          <WalletCards className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold tracking-wide uppercase">
            Categories
          </h2>
        </div>

        {categories.length === 0 ? (
          <HubEmptyState message="No allowance categories have been configured." />
        ) : (
          <div className="divide-y divide-border/70">
            {categories.map((category) => (
              <Link
                key={category.id}
                href={`/administration/allowances/${category.id}`}
                className="grid gap-5 py-5 hover:bg-muted/20 md:grid-cols-[1fr_10rem_10rem]"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{category.name}</p>

                    {category.code && (
                      <Badge variant="outline">{category.code}</Badge>
                    )}

                    <Badge variant={activeStateBadgeVariant(category.isActive)}>
                      {category.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>

                  <p className="mt-2 text-xs text-muted-foreground">
                    {category.description || "No description provided."}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">Contract uses</p>
                  <p className="mt-1 text-sm font-medium">
                    {category.contractAllowanceCount}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">Taxable</p>
                  <p className="mt-1 text-sm font-medium">
                    {category.isTaxableDefault ? "Yes" : "No"}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </SettingsSectionChrome>
  );
}
