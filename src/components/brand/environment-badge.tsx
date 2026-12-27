import { cn } from "@/lib/utils";

/**
 * Small "STAGING" pill beside the EdgeConnect lockup on a non-production
 * server (APP_ENVIRONMENT, see environmentLabel). Renders nothing in
 * production. Separate from the brand: amber, so it never reads as part of
 * the logo.
 */
export function EnvironmentBadge({ label, className }: { label: string | null | undefined; className?: string }) {
  if (!label) return null;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border border-warning/50 bg-warning-bg px-1.5 py-px text-[0.625rem] leading-4 font-semibold tracking-[0.06em] text-warning-ink uppercase",
        className,
      )}
      title={`${label} copy, not the live system`}
      data-testid="environment-badge"
    >
      {label}
    </span>
  );
}
