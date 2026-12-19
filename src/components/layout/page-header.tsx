import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { HelpLink } from "@/src/components/layout/help-link";
import { PageActions } from "@/src/components/layout/page-actions";
import { UI_MOTION, UI_TYPOGRAPHY } from "@/src/config/ui-typography";

export {
  FormPageActions,
  PageActions,
  PageActionsEnd,
  PageActionsStart,
} from "@/src/components/layout/page-actions";

type PageHeaderProps = {
  title: string;
  /** Text under the title; may hold a <Term> for a word that needs explaining. */
  description?: ReactNode;
  /**
   * Compact identity row: `[code] [name] / [section]`.
   * When `code` + `section` are set, renders the one-line workspace header
   * instead of a stacked bold title.
   */
  code?: string;
  section?: string;
  /** Status / health cluster on the right of the identity row. */
  status?: ReactNode;
  // No back link or crumbs here: breadcrumbs live only in the app header
  // (resolve-breadcrumb.ts), which also gives phones a "‹ parent" link.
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
   * Detail pages: PageActionsEnd for Edit / primary only — "back" is the
   * header breadcrumb parent.
   */
  actions?: ReactNode;
  /** Small labelled facts under a record title (manager, start date…). */
  facts?: PageHeaderFact[];
  /** `band` (default): theme-tinted header card. `plain`: no surface. */
  variant?: "band" | "plain";
  /**
   * Small Help link at the end of the header actions. By default it goes to
   * the guide for the page's address (helpHrefForPath in config/guides),
   * else Guides; pass a guide anchor (e.g. "/guides#payroll") to choose, or
   * `null` to hide it (e.g. on Guides itself).
   */
  helpHref?: string | null;
  className?: string;
};

export type PageHeaderFact = { label: string; value: ReactNode };

function IdentityAvatar({ avatar }: { avatar: ReactNode | string }) {
  if (typeof avatar !== "string") {
    return <>{avatar}</>;
  }
  return (
    <Avatar
      className="nx-page-band-avatar size-12 shrink-0 sm:size-16"
      aria-hidden
    >
      <AvatarFallback className="bg-card text-base font-semibold tracking-wide text-primary sm:text-xl">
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
  icon: Icon,
  badge,
  avatar,
  facts,
  actions,
  variant = "band",
  helpHref,
  className,
}: PageHeaderProps) {
  const useIdentityRow = Boolean(code || section);
  const help =
    helpHref === null ? null : <HelpLink href={helpHref ?? undefined} />;

  return (
    <div
      data-slot="page-header"
      data-variant={variant}
      className={cn(
        "group/page-header flex flex-col gap-2",
        variant === "band" && "nx-page-band",
        className,
      )}
    >
      {useIdentityRow ? (
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-5 gap-y-3">
          <div className="flex min-w-0 flex-[1_1_16rem] items-start gap-3.5 sm:gap-4">
            {avatar != null ? <IdentityAvatar avatar={avatar} /> : null}
            <div className="min-w-0 flex-1 space-y-1.5">
              <h1
                className={cn(
                  "flex min-w-0 max-w-full flex-wrap items-center gap-x-2.5 gap-y-1",
                  UI_TYPOGRAPHY.identityTitle,
                )}
              >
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
                      className="text-muted-foreground shrink-0 text-base font-semibold sm:text-lg"
                    >
                      {section}
                    </span>
                  </>
                ) : null}
              </h1>
              {code || description || badge ? (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] text-muted-foreground">
                  {description ? <span>{description}</span> : null}
                  {description && code ? (
                    <span className="text-muted-foreground/50" aria-hidden>
                      ·
                    </span>
                  ) : null}
                  {code ? (
                    <span
                      data-slot="page-code"
                      className="font-mono text-[0.8125rem] font-semibold tracking-tight"
                    >
                      {code}
                    </span>
                  ) : null}
                  {badge}
                </p>
              ) : null}
              {facts && facts.length > 0 ? (
                <dl className="flex flex-wrap gap-x-7 gap-y-2 pt-2">
                  {facts.map((fact) => (
                    <div key={fact.label} className="min-w-0">
                      <dt className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        {fact.label}
                      </dt>
                      <dd className="mt-0.5 text-sm font-medium text-heading">
                        {fact.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          </div>
          <div className="flex w-full min-w-0 max-w-full flex-wrap items-center justify-start gap-2 lg:w-auto lg:justify-end">
            {status}
            {actions != null ? (
              <PageActions>
                {actions}
                {help}
              </PageActions>
            ) : (
              help
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 max-w-full flex-[1_1_16rem] items-start gap-3.5">
            {Icon ? (
              <span className="nx-page-band-icon" aria-hidden>
                <Icon className={cn("size-5", UI_MOTION.iconHover)} />
              </span>
            ) : null}
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className={cn(UI_TYPOGRAPHY.pageTitle, "wrap-break-word")}>
                  {title}
                </h1>
                {badge}
              </div>
              {description ? (
                <p className={UI_TYPOGRAPHY.pageDescription}>{description}</p>
              ) : null}
            </div>
          </div>
          {actions != null ? (
            <PageActions>
              {actions}
              {help}
            </PageActions>
          ) : help ? (
            <div className="ml-auto flex shrink-0 items-center">{help}</div>
          ) : null}
        </div>
      )}
    </div>
  );
}
