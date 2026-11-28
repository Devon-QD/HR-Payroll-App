import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { getAllowanceCategoryById } from "@/src/modules/admin/data/get-allowance-categories";

export const metadata: Metadata = {
  title: "Allowance Category",
};

export const dynamic = "force-dynamic";

export default async function AllowanceCategoryPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  const { id } = await params;
  const category = await getAllowanceCategoryById(id);

  if (!category) {
    notFound();
  }

  return (
    <SettingsSectionChrome
        code={category.code || undefined}
        title={category.name}
        section="Allowance"
        description={category.description || "Allowance category profile and default treatment."}
        status={
          <Badge variant={activeStateBadgeVariant(category.isActive)}>
            {category.isActive ? "Active" : "Inactive"}
          </Badge>
        }
        actions={
          <Button
            nativeButton={false}
            render={
              <Link href={`/administration/allowances/${category.id}/edit`} />
            }
          >
            <Pencil />
            Edit category
          </Button>
        }
      >


      <section className="grid gap-8 md:grid-cols-3">
        <div>
          <p className="text-xs text-muted-foreground">Taxable by default</p>
          <p className="mt-1 text-sm font-medium">
            {category.isTaxableDefault ? "Yes" : "No"}
          </p>
        </div>

        <div>
          <p className="text-xs text-muted-foreground">Included in gratuity</p>
          <p className="mt-1 text-sm font-medium">
            {category.includedInGratuityDefault ? "Yes" : "No"}
          </p>
        </div>

        <div>
          <p className="text-xs text-muted-foreground">
            Contract allowance records
          </p>
          <p className="mt-1 text-sm font-medium">
            {category.contractAllowanceCount}
          </p>
        </div>
      </section>
    </SettingsSectionChrome>
  );
}
