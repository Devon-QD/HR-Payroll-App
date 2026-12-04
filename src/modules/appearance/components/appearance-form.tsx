"use client";

import { useEffect, useState } from "react";
import { CheckIcon, SaveIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  customPaletteTokens,
  THEME_PALETTES,
  type OrgTheme,
  type OrgThemePalette,
} from "@/src/lib/theme/palettes";
import {
  saveOrgTheme,
  type SaveOrgThemeState,
} from "@/src/modules/appearance/actions/save-org-theme";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

type Swatches = [string, string, string, string];

type Option = {
  id: OrgThemePalette;
  label: string;
  description: string;
  swatches: Swatches;
};

function buildOptions(theme: OrgTheme): Option[] {
  const options: Option[] = THEME_PALETTES.map((palette) => ({
    id: palette.id,
    label: palette.label,
    description: palette.description,
    swatches: [
      palette.primary,
      palette.primaryHover,
      palette.tint,
      palette.heading,
    ],
  }));

  if (theme.customHex) {
    const tokens = customPaletteTokens(theme.customHex);
    options.push({
      id: "custom",
      label: "Custom",
      description: `Your existing brand accent ${theme.customHex}`,
      swatches: [
        tokens["--palette-primary"]!,
        tokens["--palette-primary-hover"]!,
        tokens["--palette-tint"]!,
        tokens["--palette-heading"]!,
      ],
    });
  }

  return options;
}

const initialState: SaveOrgThemeState = { status: "idle" };

export function AppearanceForm({
  theme,
  canEdit,
}: {
  theme: OrgTheme;
  canEdit: boolean;
}) {
  const options = buildOptions(theme);
  const [selected, setSelected] = useState<OrgThemePalette>(theme.palette);
  const [state, formAction, isPending] = useKeepValuesFormAction(
    saveOrgTheme,
    initialState,
  );
  const dirty = selected !== theme.palette || theme.source !== "setting";

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    }
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  return (
    // The theme picker always shows the organisation colour, even though
    // Settings itself wears the Assets & Settings area colour.
    <form onSubmit={formAction} className="space-y-6" data-area="none">
      <section
        aria-labelledby="org-theme-heading"
        className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card"
      >
        <div className="space-y-1">
          <h2 id="org-theme-heading" className="text-base font-semibold text-heading">
            Organisation theme
          </h2>
          <p className="text-sm text-muted-foreground">
            Applies to everyone in the organisation. Light mode only. Printed
            documents keep their own fixed look.
          </p>
          {theme.source === "brand-accent" ? (
            <p className="text-sm text-muted-foreground">
              Nothing has been saved here yet. The current look comes from your
              existing brand accent ({theme.customHex}), matched to the closest
              theme. Save to confirm it or pick another.
            </p>
          ) : null}
        </div>

        <fieldset disabled={!canEdit || isPending}>
          <legend className="sr-only">Colour theme</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {options.map((option) => {
              const active = selected === option.id;
              return (
                <label
                  key={option.id}
                  className={cn(
                    "group relative flex cursor-pointer flex-col gap-3 rounded-xl border bg-card p-3 transition-[border-color,box-shadow] duration-hover ease-motion",
                    "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/40",
                    active
                      ? "border-primary shadow-[0_0_0_1px_var(--primary)]"
                      : "border-border hover:border-primary/50",
                  )}
                >
                  <input
                    type="radio"
                    name="palette"
                    value={option.id}
                    checked={active}
                    onChange={() => setSelected(option.id)}
                    className="sr-only"
                  />
                  <span className="grid grid-cols-4 gap-1.5" aria-hidden>
                    {option.swatches.map((hex, index) => (
                      <span
                        key={`${option.id}-${index}`}
                        className="h-7 border border-black/5"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </span>
                  <span className="flex items-start gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-heading">
                        {option.label}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {option.description}
                      </span>
                    </span>
                    {active ? (
                      <CheckIcon className="size-4 text-primary" aria-label="Selected" />
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </section>

      {canEdit ? (
        <div className="flex items-center justify-end gap-3">
          {dirty ? (
            <span className="text-sm text-muted-foreground">Unsaved changes</span>
          ) : null}
          <Button type="submit" disabled={isPending || !dirty}>
            <SaveIcon />
            {isPending ? "Saving…" : "Save appearance"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Only administrators who can edit the company profile can change the
          theme.
        </p>
      )}
    </form>
  );
}
