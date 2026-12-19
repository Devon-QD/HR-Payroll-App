import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Pencil } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { getAllowanceCategoryById } from "@/src/modules/admin/data/get-allowance-categories";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { todayIsoDate } from "@/src/lib/today";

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
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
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


      {category.effectiveTo && category.effectiveTo < todayIsoDate() ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          The dispensation expired on {category.effectiveTo}. Payroll treats this allowance as taxable until a new approval is recorded.
        </p>
      ) : null}
      {category.taxClassification !== "TAXABLE" && category.exemptionRequiresApproval && !category.birApprovalReference ? (
        <p className="rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          This exemption has no BIR approval reference. Payroll will keep the amount in PAYE until a reference and effective date are recorded.
        </p>
      ) : null}

      <section className="grid gap-8 md:grid-cols-3">
        <div>
          <p className="text-xs text-muted-foreground">Classification</p>
          <p className="mt-1 text-sm font-medium">{category.taxClassification.replaceAll("_", " ")}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">PAYE / NIS / Health</p>
          <p className="mt-1 text-sm font-medium">
            {[category.payeApplicable ? "PAYE" : null, category.nisApplicable ? "NIS" : null, category.healthApplicable ? "Health" : null].filter(Boolean).join(", ") || "None"}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">TD4 category</p>
          <p className="mt-1 text-sm font-medium">{category.td4Category.replaceAll("_", " ")}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">BIR reference</p>
          <p className="mt-1 text-sm font-medium">{category.birApprovalReference || "Not recorded"}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Effective</p>
          <p className="mt-1 text-sm font-medium">
            {category.effectiveFrom || "—"} to {category.effectiveTo || "open"}
          </p>
        </div>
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

      {category.taxRevisions.length > 0 ? (
        <section>
          <h2 className="text-sm font-semibold">Tax treatment history</h2>
          <ul className="mt-3 divide-y divide-border/70 text-sm">
            {category.taxRevisions.map((revision) => (
              <li key={revision.id} className="py-3">
                <p>{revision.previousClassification || "—"} → {revision.newClassification || "—"}</p>
                <p className="mt-1 text-xs text-muted-foreground">{revision.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </SettingsSectionChrome>
  );
}
