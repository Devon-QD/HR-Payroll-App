"use client";

import { useState } from "react";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";

import {
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { rememberDisplayChoice } from "@/src/modules/appearance/actions/remember-display-choice";
import {
  applyColorScheme,
  COLOR_SCHEME_LABELS,
  COLOR_SCHEMES,
  parseColorScheme,
  type ColorScheme,
} from "@/src/lib/theme/color-scheme";

const ICONS: Record<ColorScheme, LucideIcon> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

function readScheme(): ColorScheme {
  if (typeof document === "undefined") return parseColorScheme(undefined);
  return parseColorScheme(document.documentElement.getAttribute("data-color-scheme"));
}

/**
 * Theme picker for the account menu: Light, Dark or Match system. Applied
 * instantly (no reload), and remembered for the person on every device. Only rendered while
 * the menu is open, so reading <html> on first render is safe.
 */
export function ColorSchemeMenuGroup() {
  const [scheme, setScheme] = useState<ColorScheme>(readScheme);

  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Theme</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={scheme}
        onValueChange={(value) => {
          const next = parseColorScheme(value);
          applyColorScheme(next);
          void rememberDisplayChoice({ scheme: next }).catch(() => undefined);
          setScheme(next);
        }}
      >
        {COLOR_SCHEMES.map((option) => {
          const Icon = ICONS[option];
          return (
            <DropdownMenuRadioItem
              key={option}
              value={option}
              closeOnClick={false}
              data-testid={`color-scheme-${option}`}
            >
              <Icon aria-hidden />
              {COLOR_SCHEME_LABELS[option]}
            </DropdownMenuRadioItem>
          );
        })}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  );
}
