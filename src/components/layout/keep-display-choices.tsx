"use client";

import { useEffect } from "react";

import { colorSchemeCookie } from "@/src/lib/theme/color-scheme";
import { densityCookie } from "@/src/lib/theme/density";
import type { DisplayChoices } from "@/src/lib/theme/display-choices";
import { motionCookie } from "@/src/lib/theme/motion";

/** Copies the person's choices to this browser, so its sign-in page looks right too. */
export function KeepDisplayChoices({ scheme, density, motion }: DisplayChoices) {
  useEffect(() => {
    if (scheme) document.cookie = colorSchemeCookie(scheme);
    if (density) document.cookie = densityCookie(density);
    if (motion) document.cookie = motionCookie(motion);
  }, [scheme, density, motion]);
  return null;
}
