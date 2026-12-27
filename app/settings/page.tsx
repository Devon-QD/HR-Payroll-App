import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Settings } from "lucide-react";

import {
  HubSectionNav,
  HubShortcutGrid,
  HubShortcutLink,
} from "@/src/components/layout/hub-ui";
import { SettingsSearch } from "@/src/components/settings/settings-search";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { filterSettingsGroups } from "@/src/config/settings-nav.config";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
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

  const assetsEnabled = await isFeatureEnabled("assets");
  const groups = filterSettingsGroups({
    canAny: capabilities.canAny,
    isSystemAdmin: capabilities.isSystemAdmin,
    assetsEnabled,
  });

  if (groups.length === 0) {
    notFound();
  }

  return (
    <SettingsSectionChrome
      title="Settings"
      description="Everything that controls how the app behaves, in one place. You only see the areas your role can open."
      icon={Settings}
    >
      <SettingsSearch assetsEnabled={assetsEnabled}>
      {groups.length > 1 ? (
        <HubSectionNav
          items={groups.map((group) => ({
            href: `#${group.id}`,
            label: group.label,
          }))}
        />
      ) : null}

      <div className="space-y-6 sm:space-y-8">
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
      </SettingsSearch>
    </SettingsSectionChrome>
  );
}
