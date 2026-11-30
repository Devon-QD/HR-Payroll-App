import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { PageActions } from "@/src/components/layout/page-actions";
import {
  PageBreadcrumbs,
  type PageCrumb,
} from "@/src/components/page-breadcrumbs";
import { UI_MOTION, UI_TYPOGRAPHY } from "@/src/config/ui-typography";

export {
  FormPageActions,
  PageActions,
  PageActionsEnd,
  PageActionsStart,
} from "@/src/components/layout/page-actions";

export type { PageCrumb };

type PageHeaderProps = {
  title: string;
  description?: string;
  /**
   * Compact identity row: `[code] [name] / [section]`.
   * When `code` + `section` are set, renders the one-line workspace header
   * instead of a stacked bold title.
   */
  code?: string;
  section?: string;
  /** Status / health cluster on the right of the identity row. */
  status?: ReactNode;
  /**
   * Parent navigation — themed frosted back + crumbs on sub-pages.
   */
  backHref?: string;
  backLabel?: string;
  crumbs?: PageCrumb[];
  /** Lucide icon beside the title (legacy pages without code/section). */
  icon?: LucideIcon;
  /** Optional badge beside the title (e.g. position). */
  badge?: ReactNode;
  /**
   * Initials (or custom node) for People/Me identity avatars.
   * Photo upload can replace this later — slot is ready.
   */
  avatar?: ReactNode | string;
  /**
   * @deprecated Left accent bar removed — kept so callers compile; ignored.
   */
  titleAccentClassName?: string;
  /**
   * Header actions. Forms: FormPageActions (Cancel left, Save right).
   * Detail pages: PageActionsEnd for Edit / primary only — back lives in backHref.
   */
  actions?: ReactNode;
  className?: string;
};

function IdentityAvatar({ avatar }: { avatar: ReactNode | string }) {
  if (typeof avatar !== "string") {
    return <>{avatar}</>;
  }
  return (
    <Avatar size="sm" className="shrink-0" aria-hidden>
      <AvatarFallback className="text-[0.65rem] font-semibold tracking-wide">
        {avatar}
      </AvatarFallback>
    </Avatar>
  );
}

export function PageHeader({
  title,
  description,
  code,
  section,
  status,
  backHref,
  backLabel = "Back",
  crumbs,
  icon: Icon,
  badge,
  avatar,
  actions,
  className,
}: PageHeaderProps) {
  const useIdentityRow = Boolean(code || section);
  const themedNav =
    backHref || (crumbs && crumbs.length > 0) ? (
      <PageBreadcrumbs
        backHref={backHref}
        backLabel={backLabel}
        crumbs={crumbs}
      />
    ) : null;

  return (
    <div
      data-slot="page-header"
      className={cn("group/page-header flex flex-col gap-2", className)}
    >
      {themedNav}

      {useIdentityRow ? (
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <h1
            className={cn(
              "flex min-w-0 max-w-full flex-[1_1_12rem] flex-wrap items-center gap-x-2.5 gap-y-1",
              UI_TYPOGRAPHY.identityTitle,
            )}
          >
            {avatar != null ? <IdentityAvatar avatar={avatar} /> : null}
            {code ? (
              <span
                data-slot="page-code"
                className="text-muted-foreground font-mono text-xs font-semibold tracking-tight sm:text-[0.8125rem]"
              >
                {code}
              </span>
            ) : null}
            <span data-slot="page-header-name" className="min-w-0 wrap-break-word">
              {title}
            </span>
            {section ? (
              <>
                <span
                  className="text-muted-foreground/40 font-normal"
                  aria-hidden
                >
                  /
                </span>
                <span
                  data-slot="page-section"
                  className="text-muted-foreground shrink-0 text-[0.9375rem] font-semibold"
                >
                  {section}
                </span>
              </>
            ) : null}
            {badge}
          </h1>
          <div className="flex w-full min-w-0 max-w-full flex-wrap items-center justify-start gap-2 lg:w-auto lg:justify-end">
            {status}
            {actions != null ? <PageActions>{actions}</PageActions> : null}
          </div>
        </div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 max-w-full flex-[1_1_16rem] space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {Icon ? (
                <Icon
                  className={cn("size-5 shrink-0", UI_MOTION.iconHover)}
                  aria-hidden
                />
              ) : null}
              <h1 className={cn(UI_TYPOGRAPHY.pageTitle, "wrap-break-word")}>
                {title}
              </h1>
              {badge}
            </div>
            {description ? (
              <p className={UI_TYPOGRAPHY.pageDescription}>{description}</p>
            ) : null}
          </div>
          {actions != null ? <PageActions>{actions}</PageActions> : null}
        </div>
      )}

      {useIdentityRow && description ? (
        <p className={UI_TYPOGRAPHY.pageDescription}>{description}</p>
      ) : null}
    </div>
  );
}
