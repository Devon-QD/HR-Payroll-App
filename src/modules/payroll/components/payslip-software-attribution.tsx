import { buildLabel } from "@/src/config/app.config";
import {
  productAttribution,
  productBrand,
  productCopyrightYear,
} from "@/src/config/brand";
import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";

/**
 * Software credit for a payslip. Always a sibling of the official document,
 * never nested inside it. No shared border or background.
 */
export function PayslipSoftwareAttribution() {
  const version = buildLabel().startsWith("v")
    ? buildLabel().split(" · ")[0]
    : `v${buildLabel()}`;

  return (
    <div
      data-payslip-attribution=""
      className="mt-[5mm] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-transparent text-[7.5pt] leading-snug text-paper-ink-muted print:break-inside-avoid"
    >
      <EdgeConnectLockup size="xs" />
      <p className="min-w-0 text-paper-ink-muted">
        Generated with {productBrand.name} {version} · {productAttribution} ·{" "}
        <span suppressHydrationWarning>{productCopyrightYear()}</span>
      </p>
    </div>
  );
}
