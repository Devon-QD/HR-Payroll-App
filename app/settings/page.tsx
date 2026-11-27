import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Settings } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubSectionNav,
  HubShortcutGrid,
  HubShortcutLink,
} from "@/src/components/layout/hub-ui";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { filterSettingsGroups } from "@/src/config/settings-nav.config";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Settings",
};

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const capabilities = await getUserCapabilities();

  if (!capabilities) {
    redirect("/login");
  }

  const groups = filterSettingsGroups(capabilities);

  if (groups.length === 0) {
    notFound();
  }

  return (
    <PageShell size="lg">
      <PageHeader
        title="Settings"
        description="Everything that controls how the app behaves, in one place. You only see the areas your role can open."
        icon={Settings}
      />

      {groups.length > 1 ? (
        <HubSectionNav
          items={groups.map((group) => ({
            href: `#${group.id}`,
            label: group.label,
          }))}
        />
      ) : null}

      <div className="space-y-10">
        {groups.map((group) => (
          <section
            key={group.id}
            id={group.id}
            aria-labelledby={`${group.id}-heading`}
            className="scroll-mt-28 space-y-4"
          >
            <div className="space-y-1">
              <SectionHeading id={`${group.id}-heading`}>
                {group.label}
              </SectionHeading>
              <p className="text-sm text-muted-foreground">
                {group.description}
              </p>
            </div>
            <HubShortcutGrid>
              {group.items.map((item) => (
                <HubShortcutLink
                  key={item.href}
                  href={item.href}
                  label={item.label}
                  description={item.description}
                  icon={item.icon}
                />
              ))}
            </HubShortcutGrid>
          </section>
        ))}
      </div>
    </PageShell>
  );
}
