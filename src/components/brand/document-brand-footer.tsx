import { cn } from "@/lib/utils";
import { buildLabel } from "@/src/config/app.config";
import { productAttribution, productBrand, productCopyrightYear } from "@/src/config/brand";

import { EdgeConnectLockup } from "./edgeconnect-lockup";
import "./brand.css";

/**
 * One quiet line at the foot of printed reports and documents:
 * [EdgeConnect lockup]  Generated with EdgeConnect v0.52.0 · A product of
 * Inverted Edge Solutions Limited · © 2026. Always light ink (paper), and
 * never coloured, so the customer's own heading stays the document's
 * identity.
 */
export function DocumentBrandFooter({ className }: { className?: string }) {
  return (
    <footer
      className={cn(
        "ec-on-light ec-rule-light ec-doc-footer mt-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t pt-3 text-[10px] leading-4 print:mt-4 print:break-inside-avoid",
        className,
      )}
      data-testid="document-brand-footer"
    >
      <EdgeConnectLockup size="xs" />
      <p className="tabular-nums">
        Generated with {productBrand.name} {buildLabel()} ·{" "}
        <a
          href={productBrand.companyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-inherit no-underline hover:underline"
        >
          {productAttribution}
        </a>{" "}
        · <span suppressHydrationWarning>{productCopyrightYear()}</span>
      </p>
    </footer>
  );
}
