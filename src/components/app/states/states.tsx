import type { ComponentType, ReactNode } from "react";
import Link from "next/link";
import {
  CircleAlert,
  FileQuestion,
  Home,
  Inbox,
  Loader2,
  RotateCw,
} from "lucide-react";

import { ForgetNavMemory } from "@/src/components/shell/forget-nav-memory";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Shared Loading / Empty / Error / Not-found states (DISCOVERY-REPORT §13.2).
 * Token-only styling; one tone and layout for every module.
 *
 * - `panel`  — centred block inside a page or card (default)
 * - `dashed` — compact dashed box inside a list or hub section
 *              (the former `HubEmptyState` look)
 */
export type StateVariant = "panel" | "dashed";

type StateFrameProps = {
  icon?: ComponentType<{ className?: string }>;
  iconClassName?: string;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  variant?: StateVariant;
  className?: string;
  role?: "status" | "alert";
  /**
   * `h1` when the state stands in for the whole page (not found / no access),
   * so the page still has a main heading; `p` inside a page that has one.
   */
  titleAs?: "p" | "h1";
};

function StateFrame({
  icon: Icon,
  iconClassName,
  title,
  description,
  action,
  children,
  variant = "panel",
  className,
  role,
  titleAs: TitleTag = "p",
}: StateFrameProps) {
  return (
    <div
      role={role}
      className={cn(
        "text-center text-sm text-muted-foreground",
        variant === "panel"
          ? "space-y-3 py-12"
          : "space-y-2 rounded-xl border border-dashed border-border-strong bg-card/70 px-4 py-8",
        className,
      )}
    >
      {Icon ? (
        <span
          className={cn(
            "nx-empty-illustration mx-auto grid place-items-center rounded-full",
            variant === "panel" ? "mb-4 size-16" : "mb-3 size-12",
          )}
          aria-hidden
        >
          <Icon
            className={cn(
              variant === "panel" ? "size-7" : "size-5",
              "text-primary",
              iconClassName,
            )}
            aria-hidden
          />
        </span>
      ) : null}
      {title ? (
        <TitleTag className="font-heading text-base font-semibold text-heading">
          {title}
        </TitleTag>
      ) : null}
      {description ? (
        <p className={variant === "panel" ? "mx-auto max-w-md" : undefined}>
          {description}
        </p>
      ) : null}
      {children}
      {action ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-center gap-2",
            variant === "panel" ? "pt-1" : "mt-4",
          )}
        >
          {action}
        </div>
      ) : null}
    </div>
  );
}

export type EmptyStateProps = Omit<StateFrameProps, "role" | "iconClassName">;

/** Nothing to show yet: say why and offer the next step. */
export function EmptyState({ icon = Inbox, ...props }: EmptyStateProps) {
  return <StateFrame icon={icon} {...props} />;
}

export type ErrorStateProps = {
  title?: ReactNode;
  description?: ReactNode;
  /** Server error digest — matches the server log entry. */
  digest?: string;
  onRetry?: () => void;
  homeHref?: string;
  homeLabel?: string;
  variant?: StateVariant;
  className?: string;
};

/** Something failed: retry, go somewhere safe, and quote the reference. */
export function ErrorState({
  title = "Something went wrong",
  description = "This page could not be loaded. Try again — if it keeps happening, send the reference below to your administrator.",
  digest,
  onRetry,
  homeHref,
  homeLabel = "Dashboard",
  variant = "panel",
  className,
}: ErrorStateProps) {
  return (
    <StateFrame
      role="alert"
      variant={variant}
      className={className}
      icon={CircleAlert}
      iconClassName="text-destructive"
      title={title}
      description={description}
      action={
        onRetry || homeHref ? (
          <>
            {onRetry ? (
              <Button type="button" onClick={onRetry}>
                <RotateCw />
                Try again
              </Button>
            ) : null}
            {homeHref ? (
              <Button
                nativeButton={false}
                variant="outline"
                render={<Link href={homeHref} />}
              >
                <Home />
                {homeLabel}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {digest ? (
        <p className="font-mono text-xs text-muted-foreground">
          Reference: {digest}
        </p>
      ) : null}
    </StateFrame>
  );
}

export type NotFoundStateProps = {
  title?: ReactNode;
  description?: ReactNode;
  homeHref?: string;
  homeLabel?: string;
  className?: string;
};

/** Record or page missing (or hidden by permissions — we don't say which). */
export function NotFoundState({
  title = "Page not found",
  description = "This record or page doesn't exist, or you don't have access to it.",
  homeHref = "/",
  homeLabel = "Dashboard",
  className,
}: NotFoundStateProps) {
  return (
    <>
      {/* The rail must not send anyone back here (navigation memory). */}
      <ForgetNavMemory />
      <StateFrame
        className={className}
        icon={FileQuestion}
        titleAs="h1"
        title={title}
        description={description}
        action={
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={homeHref} />}
          >
            <Home />
            {homeLabel}
          </Button>
        }
      />
    </>
  );
}

export type LoadingStateProps = {
  /** `inline`: spinner + label; `rows`: list skeleton. */
  variant?: "inline" | "rows";
  label?: string;
  rows?: number;
  className?: string;
};

/**
 * In-page loading. Route-level loading uses `PageLoading`
 * (`src/components/layout/page-loading.tsx`), which mirrors the page layout.
 */
export function LoadingState({
  variant = "inline",
  label = "Loading…",
  rows = 4,
  className,
}: LoadingStateProps) {
  if (variant === "rows") {
    return (
      <div
        role="status"
        aria-label={label}
        className={cn("space-y-2", className)}
      >
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton key={index} className="h-10 w-full" />
        ))}
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      className={cn(
        "flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground",
        className,
      )}
    >
      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
      {label}
    </div>
  );
}
