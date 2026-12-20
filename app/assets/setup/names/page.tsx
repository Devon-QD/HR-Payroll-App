import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SpellCheck } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { AssetSectionTabs, AssetSetupTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { NameGroupCard } from "@/src/modules/assets/components/name-group-card";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getNameGroups } from "@/src/modules/assets/data/get-name-groups";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import type { NameGroup } from "@/src/modules/assets/lib/name-groups";

export const metadata: Metadata = {
  title: "Model names",
};

export const dynamic = "force-dynamic";

/**
 * Makes and models written more than one way on the register ("HP" and
 * "hp", "LaserJet M404" and "LaserJet M4O4"). Nothing changes until someone
 * who may edit every asset picks the spelling to keep. New entries already
 * take the register's spelling (v0.221.0); this tidies the older ones.
 */
export default async function ModelNamesPage() {
  const access = await requireAssetAccess("edit");
  if (!access.canEverywhere("edit")) notFound();
  const { makes, models } = await getNameGroups(access.organizationId);

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Model names"
        icon={SpellCheck}
        description="Makes and models written more than one way, so the same printer shows up as two models. Pick the spelling to keep and tick the ones that are really the same name. Nothing changes until you save, and each asset's history keeps the old spelling."
      />
      <AssetSectionTabs access={access} current="setup" />
      <AssetSetupTabs access={access} current="names" />

      <Section title="Makes" groups={makes} empty="Every make is written one way." testId="name-groups-makes" />
      <Section title="Models" groups={models} empty="Every model is written one way within its make." testId="name-groups-models" />
    </PageShell>
  );
}

function Section({ title, groups, empty, testId }: { title: string; groups: NameGroup[]; empty: string; testId: string }) {
  return (
    <section className="mt-6 space-y-3" data-testid={testId}>
      <h2 className="text-sm font-semibold">
        {title}{" "}
        <span className="font-normal text-muted-foreground">
          · {groups.length === 0 ? "nothing to tidy" : `${groups.length} to check`}
        </span>
      </h2>
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        groups.map((group) => <NameGroupCard key={group.signature} group={group} />)
      )}
    </section>
  );
}
