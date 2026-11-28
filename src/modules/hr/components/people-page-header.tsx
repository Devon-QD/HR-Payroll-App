"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { PageHeader } from "@/src/components/layout/page-header";
import {
  matchNavItemPrefix,
  navigationConfig,
} from "@/src/config/navigation.config";
import { UI_SURFACE } from "@/src/config/ui-typography";
import { PeopleSectionMenu } from "@/src/modules/hr/components/people-section-menu";
import { resolvePeopleSectionIcon } from "@/src/modules/hr/lib/people-section-nav";

type PeoplePageHeaderProps = {
  title: string;
  description?: string;
  /** Identity row: `[code] [name] / [section]`. */
  code?: string;
  section?: string;
  status?: ReactNode;
  backHref?: string;
  backLabel?: string;
  /**
   * Lucide icon beside the title. Omit to resolve from People/sidebar nav.
   * Pass `null` to hide the icon. Ignored when using identity row.
   */
  icon?: LucideIcon | null;
  /** Primary page actions (e.g. New employee). Rendered left of the hamburger. */
  actions?: ReactNode;
  /** Optional badge beside the title (e.g. leadership role). */
  badge?: ReactNode;
  /** Initials string or custom avatar node for identity rows. */
  avatar?: ReactNode | string;
  /**
   * Optional header-band class (e.g. board teal wash on create/edit).
   * Employee workspace pages stay neutral like `/me` and omit this.
   */
  titleAccentClassName?: string;
  className?: string;
};

function resolveSidebarNavIcon(pathname: string): LucideIcon | null {
  for (const section of navigationConfig) {
    for (const item of section.items) {
      if (item.href === "/") {
        if (pathname === "/") {
          return item.icon;
        }
        continue;
      }

      if (pathname === item.href || matchNavItemPrefix(item, pathname)) {
        return item.icon;
      }
    }
  }
  return null;
}

/**
 * People/Leave page header. Title on the left; primary actions on the right.
 * The section hamburger is fixed (via PeopleSectionMenu) below the app header
 * so it stays reachable while scrolling on every People page.
 * Prefer identity row (`code` + `section`) on detail pages — never stack a
 * second bold title under the shell header.
 */
export function PeoplePageHeader({
  title,
  description,
  code,
  section,
  status,
  backHref,
  backLabel = "Back",
  icon,
  actions,
  badge,
  avatar,
  titleAccentClassName,
  className,
}: PeoplePageHeaderProps) {
  const pathname = usePathname();
  const useIdentityRow = Boolean(code || section);
  const resolvedIcon =
    useIdentityRow || icon === null
      ? undefined
      : (icon ??
        resolvePeopleSectionIcon(pathname) ??
        resolveSidebarNavIcon(pathname) ??
        undefined);

  return (
    <div
      className={cn(
        // Keep title/actions clear of the fixed top-right hamburger.
        "pr-12",
        UI_SURFACE.pageHeaderBand,
        titleAccentClassName,
        className,
      )}
    >
      <PageHeader
        title={title}
        description={description}
        code={code}
        section={section}
        status={status}
        backHref={backHref}
        backLabel={backLabel}
        icon={resolvedIcon}
        badge={badge}
        avatar={avatar}
        titleAccentClassName={titleAccentClassName}
        actions={actions}
      />
      <PeopleSectionMenu />
    </div>
  );
}
