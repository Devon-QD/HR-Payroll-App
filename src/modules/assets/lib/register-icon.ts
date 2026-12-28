import { createElement } from "react";
import { Armchair, Building2, Car, FireExtinguisher, Laptop, Package, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  ICT: Laptop,
  FURNITURE: Armchair,
  FACILITIES: Building2,
  FLEET: Car,
  HSE: FireExtinguisher,
};

export function registerIcon(code: string | null | undefined): LucideIcon {
  return (code && ICONS[code]) || Package;
}

/** Decorative icon for a register. */
export function RegisterIcon({ code, className }: { code: string | null | undefined; className?: string }) {
  return createElement(registerIcon(code), { className, "aria-hidden": true });
}
