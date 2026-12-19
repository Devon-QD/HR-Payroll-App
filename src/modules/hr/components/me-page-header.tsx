"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { resolveMeSectionIcon } from "@/src/modules/hr/lib/me-section-nav";

type MePageHeaderProps = {
  title: string;
  description?: string;
  code?: string;
  section?: string;
  status?: ReactNode;
  /**
   * Lucide icon beside the title. Omit to resolve from Me section nav.
   * Pass `null` to hide the icon.
   * Do not pass Lucide components from Server Components — that breaks RSC serialization.
   */
  icon?: LucideIcon | null;
  /** Optional badge beside the title (e.g. position). */
  badge?: ReactNode;
  /** Initials string or custom avatar node for identity rows. */
  avatar?: ReactNode | string;
  /**
   * Optional role/identity wash on the full header band (e.g. employee
   * leadership gradient).
   */
  titleAccentClassName?: string;
  /** Primary page actions. */
  actions?: ReactNode;
  /** Help link target (a Guides anchor); `null` hides it. Defaults by address. */
  helpHref?: string | null;
  className?: string;
};

/**
 * Self-service (`/me`) page header. Section navigation lives in MeProfileTabs.
 */
export function MePageHeader({
  title,
  description,
  code,
  section,
  status,
  icon,
  badge,
  avatar,
  titleAccentClassName,
  actions,
  helpHref,
  className,
}: MePageHeaderProps) {
  const pathname = usePathname();
  const useIdentityRow = Boolean(code || section);
  const resolvedIcon =
    useIdentityRow || icon === null
      ? undefined
      : (icon ?? resolveMeSectionIcon(pathname) ?? undefined);

  return (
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
      className={className}
      helpHref={helpHref}
      actions={
        actions ? <PageActionsEnd>{actions}</PageActionsEnd> : undefined
      }
    />
  );
}
