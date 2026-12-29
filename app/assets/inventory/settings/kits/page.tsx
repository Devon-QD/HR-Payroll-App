import type { Metadata } from "next";

import { CalmCard } from "@/src/components/record/detail";
import { requireSettingsPage, SettingsFrame } from "@/src/modules/inventory/components/settings-frame";
import { StarterKitForm, StarterKitRow } from "@/src/modules/inventory/components/starter-kit-form";
import { getStarterKitChoices, getStarterKits } from "@/src/modules/inventory/data/get-starter-kits";

export const metadata: Metadata = { title: "Starter kits" };
export const dynamic = "force-dynamic";

export default async function StarterKitsPage() {
  const access = await requireSettingsPage("kits");
  const [kits, choices] = await Promise.all([getStarterKits(access.organizationId), getStarterKitChoices(access.organizationId)]);
  return (
    <SettingsFrame access={access} current="kits" description="What a new person usually gets. On Quick issue, one tap puts the whole kit on the ticket.">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <CalmCard title="Starter kits" meta={<span className="text-xs text-muted-foreground">{kits.length}</span>}>
          {kits.length === 0 ? <p className="text-sm text-muted-foreground">No kits yet. Add one, such as a laptop, a phone and a notebook for new office staff.</p> : null}
          {kits.map((kit) => (
            <StarterKitRow key={kit.id} kit={kit} choices={choices} />
          ))}
        </CalmCard>
        <CalmCard title="Add a kit">
          <StarterKitForm choices={choices} />
        </CalmCard>
      </div>
    </SettingsFrame>
  );
}
