"use client";

import { Printer, X } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { closePrintView } from "@/src/lib/close-print-view";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";

export function AssetLabelPrintView({
  assetNumber,
  assetTag,
  assetType,
  lookupUrl,
  qrSvg,
  closeHref,
}: {
  assetNumber: string;
  assetTag: string | null;
  assetType: string;
  lookupUrl: string;
  qrSvg: string;
  closeHref: string;
}) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.print();
    }, 350);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="min-h-full bg-muted/40 print:bg-white">
      <div className="print:hidden sticky top-0 z-10 border-b border-border/70 bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <p className="truncate text-sm font-medium text-foreground">
            Label · {assetNumber}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <Button type="button" variant="outline" onClick={() => window.print()}>
              <Printer />
              Print
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => closePrintView(closeHref)}
            >
              <X />
              Close
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto flex max-w-3xl justify-center px-4 py-10 print:max-w-none print:px-0 print:py-0">
        <div className="w-[3.5in] border border-border bg-white p-4 print:border-black">
          <p className="text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase print:text-black">
            Company asset
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-foreground print:text-black">
            {assetNumber}
          </p>
          <p className="mt-1 text-sm text-muted-foreground print:text-black/80">
            {labelAssetEnum(assetType)}
            {assetTag ? ` · Tag ${assetTag}` : null}
          </p>

          <div className="mt-4 flex items-end justify-between gap-3">
            <div
              className="size-[1.35in] shrink-0 [&_svg]:h-full [&_svg]:w-full"
              dangerouslySetInnerHTML={{ __html: qrSvg }}
              aria-hidden
            />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase print:text-black/70">
                Scan to open
              </p>
              <p className="break-all font-mono text-[9px] leading-snug text-foreground print:text-black">
                {lookupUrl}
              </p>
              <p className="text-[9px] text-muted-foreground print:text-black/60">
                Opaque asset link only — no employee or cost data.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
