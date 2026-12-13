import type { AppArea } from "@/src/lib/theme/area-colours";

/**
 * Soft wash of organisation colours behind the sign-in card. Mixed with the
 * page background token, so it is pale in light mode and deep in dark mode.
 */
export function gradientWash(brandHex: string, areas: Record<AppArea, string>): string {
  return [
    `radial-gradient(70% 60% at 8% 0%, color-mix(in oklab, ${brandHex} 34%, transparent), transparent 70%)`,
    `radial-gradient(60% 55% at 100% 100%, color-mix(in oklab, ${areas.hr} 26%, transparent), transparent 70%)`,
    `radial-gradient(45% 40% at 95% 5%, color-mix(in oklab, ${areas.payroll} 18%, transparent), transparent 70%)`,
    "var(--background)",
  ].join(", ");
}
