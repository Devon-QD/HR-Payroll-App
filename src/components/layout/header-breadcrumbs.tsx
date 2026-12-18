"use client";

import { Fragment } from "react";
import Link from "next/link";
import { HoverPrefetchLink } from "@/src/components/shell/hover-prefetch-link";
import { ChevronLeft } from "lucide-react";

import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  collapseCrumbs,
  parentCrumb,
  type HeaderCrumb,
} from "@/src/components/layout/resolve-breadcrumb";

const CRUMB_TEXT = "block truncate text-[0.9375rem] leading-6";

function CrumbItem({ crumb }: { crumb: HeaderCrumb }) {
  return (
    <BreadcrumbItem className="min-w-0">
      {crumb.current ? (
        <BreadcrumbPage className={`${CRUMB_TEXT} font-semibold text-heading`}>
          {crumb.label}
        </BreadcrumbPage>
      ) : crumb.linkable ? (
        <BreadcrumbLink
          className={`${CRUMB_TEXT} font-medium hover:text-primary`}
          render={<HoverPrefetchLink href={crumb.href} />}
        >
          {crumb.label}
        </BreadcrumbLink>
      ) : (
        // A parent the viewer can't open: context only, not a dead link.
        <span className={`${CRUMB_TEXT} font-medium text-muted-foreground`}>
          {crumb.label}
        </span>
      )}
    </BreadcrumbItem>
  );
}

function CrumbRow({ crumbs }: { crumbs: HeaderCrumb[] }) {
  return crumbs.map((crumb, index) => (
    <Fragment key={`${crumb.href}-${index}`}>
      {index > 0 ? <BreadcrumbSeparator /> : null}
      <CrumbItem crumb={crumb} />
    </Fragment>
  ));
}

/**
 * The only breadcrumb on a page (DISCOVERY-REPORT §13.3).
 * - phones: "‹ parent" (or the current section on hubs)
 * - tablet / laptop: root › … › parent › current, middle levels in a menu
 * - wide screens: the full trail
 */
export function HeaderBreadcrumbs({ crumbs }: { crumbs: HeaderCrumb[] }) {
  if (crumbs.length === 0) return null;

  const parent = parentCrumb(crumbs);
  const current = crumbs[crumbs.length - 1]!;
  const { head, hidden, tail } = collapseCrumbs(crumbs);

  return (
    <Breadcrumb className="min-w-0 flex-1 overflow-hidden">
      {/* Phones */}
      <div className="flex min-w-0 items-center sm:hidden">
        {parent ? (
          parent.linkable ? (
            <HoverPrefetchLink
              href={parent.href}
              className="inline-flex min-w-0 items-center gap-1 text-[0.9375rem] font-medium text-muted-foreground transition-colors duration-hover hover:text-primary"
            >
              <ChevronLeft className="size-4 shrink-0" aria-hidden />
              <span className="sr-only">Back to </span>
              <span className="truncate">{parent.label}</span>
            </HoverPrefetchLink>
          ) : (
            <span className={`${CRUMB_TEXT} font-semibold text-heading`}>
              {current.label}
            </span>
          )
        ) : (
          <span className={`${CRUMB_TEXT} font-semibold text-heading`}>
            {current.label}
          </span>
        )}
      </div>

      {/* Tablet / laptop: collapsed middle */}
      <BreadcrumbList
        className={`hidden flex-nowrap sm:flex ${hidden.length > 0 ? "xl:hidden" : ""}`}
      >
        <CrumbRow crumbs={head} />
        {hidden.length > 0 ? (
          <>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <DropdownMenu>
                <DropdownMenuTrigger
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors duration-hover hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  aria-label={`Show ${hidden.length} more level${hidden.length === 1 ? "" : "s"}`}
                >
                  <BreadcrumbEllipsis className="size-7" />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-auto min-w-44">
                  {hidden.map((crumb) =>
                    crumb.linkable ? (
                      <DropdownMenuItem
                        key={crumb.href}
                        render={<Link href={crumb.href} />}
                      >
                        {crumb.label}
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem key={crumb.href} disabled>
                        {crumb.label}
                      </DropdownMenuItem>
                    ),
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </BreadcrumbItem>
          </>
        ) : null}
        {head.length > 0 || hidden.length > 0 ? (
          tail.length > 0 ? <BreadcrumbSeparator /> : null
        ) : null}
        <CrumbRow crumbs={tail} />
      </BreadcrumbList>

      {/* Wide screens: full trail */}
      {hidden.length > 0 ? (
        <BreadcrumbList className="hidden flex-nowrap xl:flex">
          <CrumbRow crumbs={crumbs} />
        </BreadcrumbList>
      ) : null}
    </Breadcrumb>
  );
}
