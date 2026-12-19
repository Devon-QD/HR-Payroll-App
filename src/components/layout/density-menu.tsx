"use client";

import { useState } from "react";
import { ALargeSmall, Rows2, Rows3 } from "lucide-react";

import {
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { applyDensity, DENSITIES, DENSITY_LABELS, type Density, parseDensity } from "@/src/lib/theme/density";

/** Account menu: Comfortable, Compact or Larger text, saved per browser and applied at once. */
export function DensityMenuGroup() {
  const [density, setDensity] = useState<Density>(() =>
    typeof document === "undefined" ? "comfortable" : parseDensity(document.documentElement.getAttribute("data-density")),
  );
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Layout</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={density}
        onValueChange={(value) => {
          const next = parseDensity(value);
          applyDensity(next);
          setDensity(next);
        }}
      >
        {DENSITIES.map((option) => {
          const Icon = option === "compact" ? Rows3 : option === "large" ? ALargeSmall : Rows2;
          return (
            <DropdownMenuRadioItem key={option} value={option} closeOnClick={false} data-testid={`density-${option}`}>
              <Icon aria-hidden />
              {DENSITY_LABELS[option]}
            </DropdownMenuRadioItem>
          );
        })}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  );
}
