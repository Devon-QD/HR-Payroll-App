import { cn } from "@/lib/utils";
import { buildDescription, buildLabel } from "@/src/config/app.config";
import { productAttribution, productBrand, productCopyrightYear } from "@/src/config/brand";

import "./brand.css";

/**
 * The quiet product footer: "A product of Inverted Edge Solutions Limited"
 * (links to inverted-edge.com in a new tab), then "EdgeConnect v<version> · © <year>".
 * The year comes from the clock and the version from the build, so neither
 * is ever edited by hand.
 */
export function ProductSignature({
  className,
  showVersion = true,
  align = "center",
}: {
  className?: string;
  showVersion?: boolean;
  align?: "center" | "start";
}) {
  return (
    <div
      className={cn("ec-signature", align === "start" && "ec-signature--start", className)}
      data-testid="product-signature"
    >
      <p>
        <a
          href={productBrand.companyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="ec-signature__link"
          data-testid="product-attribution"
        >
          {productAttribution}
        </a>
      </p>
      <p className="ec-signature__meta">
        {productBrand.name}
        {showVersion ? (
          <>
            {" "}
            <span title={buildDescription()} data-testid="build-label">
              {buildLabel()}
            </span>
          </>
        ) : null}
        <span aria-hidden> · </span>
        <span suppressHydrationWarning>{productCopyrightYear()}</span>
      </p>
    </div>
  );
}
