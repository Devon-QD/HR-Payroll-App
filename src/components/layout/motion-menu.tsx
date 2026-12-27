"use client";

import { useState } from "react";
import { Sparkles, ZapOff } from "lucide-react";

import {
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { rememberDisplayChoice } from "@/src/modules/appearance/actions/remember-display-choice";
import {
  applyMotionPreference,
  MOTION_PREFERENCE_LABELS,
  MOTION_PREFERENCES,
  parseMotionPreference,
  type MotionPreference,
} from "@/src/lib/theme/motion";

/** Account menu: animations on (the organisation's setting) or off, saved per browser and applied at once. */
export function MotionMenuGroup() {
  const [preference, setPreference] = useState<MotionPreference>(() =>
    typeof document === "undefined" ? "default" : parseMotionPreference(document.documentElement.getAttribute("data-motion-preference")),
  );
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Animations</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={preference}
        onValueChange={(value) => {
          const next = parseMotionPreference(value);
          applyMotionPreference(next);
          void rememberDisplayChoice({ motion: next }).catch(() => undefined);
          setPreference(next);
        }}
      >
        {MOTION_PREFERENCES.map((option) => {
          const Icon = option === "off" ? ZapOff : Sparkles;
          return (
            <DropdownMenuRadioItem key={option} value={option} closeOnClick={false} data-testid={`motion-${option}`}>
              <Icon aria-hidden />
              {MOTION_PREFERENCE_LABELS[option]}
            </DropdownMenuRadioItem>
          );
        })}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  );
}
