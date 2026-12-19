"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  PageHeader,
  type PageHeaderFact,
} from "@/src/components/layout/page-header";
import {
  matchNavItemPrefix,
  navigationConfig,
} from "@/src/config/navigation.config";
import { UI_SURFACE } from "@/src/config/ui-typography";
import { resolvePeopleSectionIcon } from "@/src/modules/hr/lib/people-section-nav";

type PeoplePageHeaderProps = {
  title: string;
  description?: string;
  /** Identity row: `[code] [name] / [section]`. */
  code?: string;
  section?: string;
  status?: ReactNode;
  /**
   * Lucide icon beside the title. Omit to resolve from People/sidebar nav.
   * Pass `null` to hide the icon. Ignored when using identity row.
   */
  icon?: LucideIcon | null;
  /** Primary page actions (e.g. New person). */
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
  facts?: PageHeaderFact[];
  /** Help link target (a Guides anchor); `null` hides it. */
  helpHref?: string | null;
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
 * Prefer identity row (`code` + `section`) on detail pages — never stack a
 * second bold title under the shell header.
 */
export function PeoplePageHeader({
  title,
  description,
  code,
  section,
  status,
  icon,
  actions,
  badge,
  avatar,
  titleAccentClassName,
  facts,
  helpHref,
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
      className={cn(UI_SURFACE.pageHeaderBand, titleAccentClassName, className)}
    >
      <PageHeader
        title={title}
        description={description}
        code={code}
        section={section}
        status={status}
        icon={resolvedIcon}
        badge={badge}
        avatar={avatar}
        titleAccentClassName={titleAccentClassName}
        facts={facts}
        actions={actions}
        helpHref={helpHref}
      />
    </div>
  );
}
