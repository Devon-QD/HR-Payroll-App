import sharp from "sharp";

import type { CorporateReportLogo } from "@/src/lib/xlsx-corporate-report";

/** Excel takes no WebP, so every logo becomes a PNG sized for print. */
export async function prepareReportLogo(
  bytes: Uint8Array,
): Promise<CorporateReportLogo> {
  const { data, info } = await sharp(bytes, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: 800, height: 400, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height };
}
