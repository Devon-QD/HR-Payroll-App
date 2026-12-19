import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Settings2 } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { AssetSectionTabs, AssetSetupTabs } from "@/src/modules/assets/components/asset-section-tabs";
import {
  EditClassificationForm,
  NewClassificationForm,
  StarterClassificationsForm,
} from "@/src/modules/assets/components/asset-setup-forms";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { countClassificationUse, loadClassificationOptions } from "@/src/modules/assets/data/get-asset-classifications";
import {
  CLASSIFICATION_KINDS,
  CLASSIFICATION_KIND_HELP,
  CLASSIFICATION_KIND_LABELS,
  missingStarterClassifications,
} from "@/src/modules/assets/lib/asset-classification-lists";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";

export const metadata: Metadata = {
  title: "Asset usage and ownership",
};

export const dynamic = "force-dynamic";

/**
 * The organisation's usage, mobility and ownership lists (phase C). Values
 * can be renamed, reordered and retired; codes are fixed so assets keep their
 * meaning. Organisation-wide configure_categories only.
 */
export default async function AssetListsPage() {
  const access = await requireAssetAccess("configure_categories");
  if (!access.canEverywhere("configure_categories")) notFound();
  const [options, usage] = await Promise.all([
    loadClassificationOptions(access.organizationId),
    countClassificationUse(access.organizationId),
  ]);
  const missing = missingStarterClassifications(options).length;

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Resources"
        description="How assets are used, how they move and how the organisation holds them. Each asset can carry one value from each list; a category can preselect them for new assets."
        icon={Settings2}
      />
      <AssetSectionTabs access={access} current="setup" />
      <AssetSetupTabs access={access} current="lists" />

      {missing > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">
            {options.length === 0
              ? "No values yet. Start from the suggested lists and change them to suit."
              : `${missing} suggested value${missing === 1 ? " is" : "s are"} not in your lists.`}
          </p>
          <StarterClassificationsForm />
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3" data-testid="classification-lists">
        {CLASSIFICATION_KINDS.map((kind) => {
          const values = options.filter((option) => option.kind === kind);
          return (
            <section key={kind} className="@container space-y-3 rounded-xl border border-border bg-card p-4" data-testid={`classification-list-${kind}`}>
              <div>
                <h2 className="text-base font-semibold">{CLASSIFICATION_KIND_LABELS[kind]}</h2>
                <p className="text-xs text-muted-foreground">{CLASSIFICATION_KIND_HELP[kind]}</p>
              </div>
              {values.length === 0 ? (
                <p className="text-sm text-muted-foreground">No values yet.</p>
              ) : (
                <ul className="divide-y divide-border/60 rounded-lg border border-border/70 text-sm">
                  {values.map((option) => (
                    <li key={option.id} className="px-3 py-2">
                      <details>
                        <summary className="cursor-pointer">
                          <span className="font-medium">{option.label}</span>{" "}
                          <span className="text-xs text-muted-foreground">
                            {usage[option.id] ? `${usage[option.id]} asset${usage[option.id] === 1 ? "" : "s"}` : "unused"}
                            {option.isActive ? "" : " · retired"}
                          </span>
                          {option.description ? (
                            <span className="block text-xs text-muted-foreground">{option.description}</span>
                          ) : null}
                        </summary>
                        <div className="mt-2">
                          <EditClassificationForm option={option} />
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
              <details className="rounded-lg border border-border/70 p-3">
                <summary className="cursor-pointer text-sm font-medium">Add a value</summary>
                <div className="mt-3">
                  <NewClassificationForm kind={kind} />
                </div>
              </details>
            </section>
          );
        })}
      </div>
    </PageShell>
  );
}
