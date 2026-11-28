"use client";

import { useState } from "react";

import { HsvColorPicker } from "@/src/components/settings/hsv-color-picker";
import {
  BRAND_ACCENT_PRESETS,
  DEFAULT_BRAND_ACCENT,
  resolveBrandAccentHex,
} from "@/src/lib/theme/brand-accent";
import { cn } from "@/lib/utils";

type Props = {
  initialHex?: string | null;
  name?: string;
};

export function BrandAccentField({
  initialHex,
  name = "brandAccent",
}: Props) {
  const [color, setColor] = useState(() =>
    resolveBrandAccentHex(initialHex || DEFAULT_BRAND_ACCENT),
  );

  return (
    <fieldset className="space-y-4" id="brand-appearance">
      <legend className="text-[0.9375rem] font-semibold tracking-tight">
        Brand accent
      </legend>
      <p className="text-sm leading-snug text-muted-foreground">
        Primary buttons, links, focus rings, and the light frosted sidebar follow
        this colour. Dark mode keeps neutral chrome and uses the accent sparingly.
      </p>
      <input type="hidden" name={name} value={color} />

      <div className="flex flex-wrap gap-2" role="list" aria-label="Presets">
        {BRAND_ACCENT_PRESETS.map((preset) => {
          const active = color === preset.hex;
          return (
            <button
              key={preset.hex}
              type="button"
              role="listitem"
              title={preset.label}
              aria-label={preset.label}
              aria-pressed={active}
              className={cn(
                "size-8 border transition-opacity",
                active
                  ? "border-foreground ring-2 ring-ring/40"
                  : "border-border opacity-85 hover:opacity-100",
              )}
              style={{ backgroundColor: preset.hex }}
              onClick={() => setColor(preset.hex)}
            />
          );
        })}
      </div>

      <HsvColorPicker value={color} onChange={setColor} />
    </fieldset>
  );
}
