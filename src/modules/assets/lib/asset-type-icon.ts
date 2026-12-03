import { createElement } from "react";

import {
  Keyboard,
  Laptop,
  Monitor,
  Mouse,
  Package,
  PcCase,
  Printer,
  Smartphone,
  Tablet,
  Usb,
  type LucideIcon,
} from "lucide-react";

/** One icon per asset type, for the register list and preview panel. */
export const ASSET_TYPE_ICONS: Record<string, LucideIcon> = {
  LAPTOP: Laptop,
  DESKTOP: PcCase,
  MONITOR: Monitor,
  PHONE: Smartphone,
  TABLET: Tablet,
  DOCK: Usb,
  KEYBOARD: Keyboard,
  MOUSE: Mouse,
  PRINTER: Printer,
  OTHER: Package,
};

export function assetTypeIcon(assetType: string): LucideIcon {
  return ASSET_TYPE_ICONS[assetType] ?? Package;
}

/** Renders the icon for an asset type (decorative). */
export function AssetTypeIcon({ assetType, className }: { assetType: string; className?: string }) {
  return createElement(ASSET_TYPE_ICONS[assetType] ?? Package, { className, "aria-hidden": true });
}
