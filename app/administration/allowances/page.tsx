import Link from "next/link";
import { notFound, redirect } from "next/navigation";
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
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { todayIsoDate } from "@/src/lib/today";

export const metadata: Metadata = {
  title: "Allowance types",
};

export const dynamic = "force-dynamic";

export default async function AllowanceCategoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tax?: string }>;
}) {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const { q, tax } = await searchParams;
  const query = (q ?? "").trim().toLowerCase();
  const allCategories = await getAllowanceCategoryList();
  const categories = allCategories.filter((category) => {
    const matchesQuery =
      query.length === 0 ||
      category.name.toLowerCase().includes(query) ||
      (category.code ?? "").toLowerCase().includes(query);
    const matchesTax = !tax || tax === "ALL" || category.taxClassification === tax;
    return matchesQuery && matchesTax;
  });
  const today = todayIsoDate();

  return (
    <SettingsSectionChrome
        title="Allowance types"
        description="Allowance types, tax classification and BIR dispensations. A name does not make an allowance exempt."
        actions={<CreateAllowanceCategoryButton />}
    >
      <HubMetricGrid columns={3}>
        <HubMetricTile
          label="Categories"
          value={allCategories.length}
          icon={WalletCards}
        />
        <HubMetricTile
          label="Active"
          value={allCategories.filter((category) => category.isActive).length}
          icon={WalletCards}
        />
        <HubMetricTile
          label="Taxable defaults"
          value={
            allCategories.filter((category) => category.taxClassification === "TAXABLE").length
          }
          icon={WalletCards}
        />
      </HubMetricGrid>

      <form className="flex flex-wrap items-end gap-3" method="get">
        <div>
          <label htmlFor="q" className="text-sm font-medium">Search</label>
          <input id="q" name="q" defaultValue={q ?? ""} placeholder="Name or code" className="mt-2 flex h-9 rounded-lg border border-input bg-card px-3 text-sm" />
        </div>
        <div>
          <label htmlFor="tax" className="text-sm font-medium">Classification</label>
          <select id="tax" name="tax" defaultValue={tax ?? "ALL"} className="mt-2 flex h-9 rounded-lg border border-input bg-card px-3 text-sm">
            <option value="ALL">All</option>
            <option value="TAXABLE">Taxable</option>
            <option value="NON_TAXABLE">Non-taxable</option>
            <option value="PARTIALLY_TAXABLE">Partially taxable</option>
          </select>
        </div>
        <button type="submit" className="h-9 rounded-lg border border-input px-3 text-sm">Filter</button>
      </form>

      <p className="text-xs text-muted-foreground">
        Contract gratuity is on base salary only, unless the gratuity policy
        counts allowances; then each contract allowance marked &ldquo;Counts
        towards gratuity&rdquo; is added.
      </p>

      <section>
        <div className="mb-4 flex items-center gap-2">
          <WalletCards className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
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

                    <Badge variant="outline">
                      {category.taxClassification === "TAXABLE"
                        ? "Taxable"
                        : category.taxClassification === "PARTIALLY_TAXABLE"
                          ? "Partially taxable"
                          : "Non-taxable"}
                    </Badge>
                    <Badge variant={activeStateBadgeVariant(category.isActive)}>
                      {category.isActive ? "Active" : "Inactive"}
                    </Badge>
                    {category.effectiveTo && category.effectiveTo < today ? (
                      <Badge variant="destructive">Dispensation expired</Badge>
                    ) : null}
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
                  <p className="text-xs text-muted-foreground">PAYE / NIS</p>
                  <p className="mt-1 text-sm font-medium">
                    {category.payeApplicable ? "PAYE" : "No PAYE"}
                    {" · "}
                    {category.nisApplicable ? "NIS" : "No NIS"}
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
