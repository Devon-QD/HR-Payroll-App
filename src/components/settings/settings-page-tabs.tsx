"use client";

import { usePathname } from "next/navigation";

import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { settingsTabsFor } from "@/src/config/settings-nav.config";

/**
 * Tabs between pages that share one Settings link (settings-nav.config.ts).
 * Renders nothing on every other page, including "new" and "edit" forms.
 */
export function SettingsPageTabs() {
  const pathname = usePathname();
  const set = settingsTabsFor(pathname);
  if (!set) return null;
  return (
    <WorkspaceEntityTabs
      ariaLabel={`${set.label} pages`}
      tabs={set.tabs.map((tab) => ({
        id: tab.href,
        href: tab.href,
        label: tab.label,
        current: tab.href === pathname,
      }))}
    />
  );
}
