import { legacyPrintAccentVars } from "@/src/lib/theme/brand-accent";
import { areaColoursCss, type AreaColours } from "@/src/lib/theme/area-colours";
import { customPaletteTokens, getThemePalette, type OrgTheme } from "@/src/lib/theme/palettes";

type Props = { theme: OrgTheme; areaColours?: AreaColours };

function block(vars: Readonly<Record<string, string>>) {
  return Object.entries(vars)
    .map(([k, v]) => `${k}: ${v};`)
    .join("\n  ");
}

/**
 * Server-rendered theme overrides that can't live in globals.css:
 * - area colours, matched to the organisation colour
 * - the "custom" palette (an existing brand accent that fits no preset)
 * - print documents keep the stored (or default) brand accent, as before
 *
 * Preset palettes need nothing here; `<html data-theme>` selects them.
 */
export function OrgBranding({ theme, areaColours }: Props) {
  const rules: string[] = [];

  // Area colours the organisation changed from the defaults in globals.css.
  // Areas are matched to the organisation colour's family (same lightness
  // and strength), so the brand and all areas sit well together.
  const brandHex =
    theme.palette === "custom" ? theme.customHex : getThemePalette(theme.palette).primary;
  const areaCss = areaColours ? areaColoursCss(areaColours, brandHex) : "";
  if (areaCss) {
    rules.push(areaCss);
  }

  if (theme.palette === "custom" && theme.customHex) {
    rules.push(
      `html[data-theme="custom"]:not(:has([data-print-document])) {\n  ${block(customPaletteTokens(theme.customHex))}\n}`,
    );
  }

  // Always emitted (default accent when none is stored), exactly as the old
  // light-mode accent block did, so print output does not change.
  rules.push(
    `html:has([data-print-document]) {\n  ${block(legacyPrintAccentVars(theme.customHex))}\n}`,
  );

  return <style dangerouslySetInnerHTML={{ __html: rules.join("\n") }} />;
}
