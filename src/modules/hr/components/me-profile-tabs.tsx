"use client";

import { usePathname } from "next/navigation";

import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import {
  filterMeProfileTabs,
  isMeProfileTabActive,
  meProfileTabs,
} from "@/src/modules/hr/lib/me-profile-tabs";

/**
 * Body tabs for My Profile — shared WorkspaceEntityTabs chrome with HR
 * employee (More holds JD / Gratuity). Sticky on long `/me` bodies.
 */
export function MeProfileTabs({
  className,
  assetsEnabled = true,
  hasDirectReports = false,
  sticky = true,
}: {
  className?: string;
  assetsEnabled?: boolean;
  hasDirectReports?: boolean;
  sticky?: boolean;
}) {
  const pathname = usePathname();
  const { canAny, user } = useAuth();

  const { primary, more } = filterMeProfileTabs(meProfileTabs, {
    canAny,
    workforceCategory: user?.employee?.workforceCategory,
    assetsEnabled,
    hasDirectReports,
  });

  if (primary.length + more.length <= 1) {
    return null;
  }

  return (
    <WorkspaceEntityTabs
      ariaLabel="My profile sections"
      sticky={sticky}
      className={className}
      tabs={primary.map((tab) => ({
        id: tab.id,
        href: tab.href,
        label: tab.label,
        current: isMeProfileTabActive(pathname, tab.href),
      }))}
      moreItems={more.map((tab) => ({
        id: tab.id,
        href: tab.href,
        label: tab.label,
        current: isMeProfileTabActive(pathname, tab.href),
      }))}
    />
  );
}
