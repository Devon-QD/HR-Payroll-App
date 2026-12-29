import type { Metadata } from "next";
import { ListTodo } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { AssetSectionTabs, AssetSetupTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { MissingDetailsForm } from "@/src/modules/assets/components/missing-details-form";
import { getDepartmentOptions } from "@/src/modules/assets/data/get-departments";
import { getFillable } from "@/src/modules/assets/data/get-missing-details";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { DETAIL_KEYS, DETAIL_LABELS, isDetailKey, type DetailKey } from "@/src/modules/assets/lib/must-have";
import { listSupplierNames } from "@/src/modules/inventory/services/supplier-link";

export const metadata: Metadata = { title: "Missing details" };
export const dynamic = "force-dynamic";

const PAGE = 25;

/** Every asset with a detail missing, on one page, with a box for each. */
export default async function MissingDetailsPage({ searchParams }: { searchParams: Promise<{ detail?: string; page?: string }> }) {
  const [access, params] = await Promise.all([requireAssetAccess("edit"), searchParams]);
  const [{ rows }, suppliers, departments] = await Promise.all([getFillable(access), listSupplierNames(access.organizationId), getDepartmentOptions(access.organizationId)]);
  const only = isDetailKey(params.detail) ? params.detail : null;
  const shown = only ? rows.filter((row) => row.missing.includes(only)) : rows;
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1));
  const count = (key: DetailKey) => rows.filter((row) => row.missing.includes(key)).length;
  const href = (next: { detail?: DetailKey | null; page?: number }) => {
    const query = new URLSearchParams();
    const detail = next.detail === undefined ? only : next.detail;
    if (detail) query.set("detail", detail);
    if (next.page && next.page > 1) query.set("page", String(next.page));
    return `/assets/setup/missing${query.size ? `?${query}` : ""}`;
  };
  const chip = "inline-flex h-8 items-center rounded-full border px-3 text-sm max-md:h-10";

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Missing details"
        icon={ListTodo}
        description="Fill in what you know and save. Leave the rest for later. Nothing already recorded is changed."
        actions={
          access.canEverywhere("configure_categories") ? (
            <Button variant="outline" nativeButton={false} render={<Link href="/assets/setup?view=categories" />}>
              Choose what is needed
            </Button>
          ) : null
        }
      />
      <AssetSectionTabs access={access} current="setup" />
      <AssetSetupTabs access={access} current="missing" />
      {rows.length === 0 ? (
        <HubEmptyState message="Nothing is missing. Every asset has the details its kind must have." />
      ) : (
        <div className="mt-4 space-y-4">
          <nav aria-label="Which detail" className="flex flex-wrap gap-2">
            <Link href={href({ detail: null })} aria-current={only === null ? "page" : undefined} className={cn(chip, only === null && "border-primary bg-primary/10 font-medium")}>
              All {rows.length}
            </Link>
            {DETAIL_KEYS.filter((key) => count(key) > 0 || key === only).map((key) => (
              <Link key={key} href={href({ detail: key })} aria-current={only === key ? "page" : undefined} className={cn(chip, only === key && "border-primary bg-primary/10 font-medium")}>
                {DETAIL_LABELS[key]} {count(key)}
              </Link>
            ))}
          </nav>
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">Every asset that needs this has it.</p>
          ) : (
            <MissingDetailsForm key={`${only}-${page}`} rows={shown.slice((page - 1) * PAGE, page * PAGE)} only={only} suppliers={suppliers} departments={departments} />
          )}
          {pages > 1 ? (
            <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
              {page > 1 ? <Link href={href({ page: page - 1 })} className="py-2 font-medium text-primary hover:underline">Previous</Link> : null}
              <span className="text-muted-foreground">
                Page {page} of {pages}
              </span>
              {page < pages ? <Link href={href({ page: page + 1 })} className="py-2 font-medium text-primary hover:underline">Next</Link> : null}
            </nav>
          ) : null}
        </div>
      )}
    </PageShell>
  );
}
