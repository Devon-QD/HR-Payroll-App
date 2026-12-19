/**
 * Animations: the organisation decides whether the app follows each
 * device's reduce-motion setting ("device", the default) or animates for
 * everyone ("on"). An organisation that saved "on" keeps it. Anyone can still turn animations off for themselves
 * on this browser (account menu; a cookie, like density).
 *
 * The root layout renders `data-motion-mode` (site) and, when the person
 * turned them off, `data-reduce-motion`. MOTION_SCRIPT adds
 * `data-reduce-motion` before paint when the site follows the device and the
 * device asks for reduced motion. Every reduced-motion rule in the CSS keys
 * off `[data-reduce-motion]` instead of the media query.
 */
export const MOTION_SETTING_CODE = "ui.motion";

export const MOTION_MODES = ["on", "device"] as const;
export type MotionMode = (typeof MOTION_MODES)[number];
export const DEFAULT_MOTION_MODE: MotionMode = "device";

export const MOTION_MODE_LABELS: Record<MotionMode, string> = {
  on: "On for everyone",
  device: "Follow each device",
};

export function parseMotionSetting(value: unknown): MotionMode {
  const mode = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).mode : value;
  return mode === "on" || mode === "device" ? mode : DEFAULT_MOTION_MODE;
}

/** Personal choice on this browser. */
export const MOTION_PREFERENCES = ["default", "off"] as const;
export type MotionPreference = (typeof MOTION_PREFERENCES)[number];
export const MOTION_COOKIE = "nx-motion";

export const MOTION_PREFERENCE_LABELS: Record<MotionPreference, string> = {
  default: "On",
  off: "Off",
};

export function parseMotionPreference(value: unknown): MotionPreference {
  return value === "off" ? "off" : "default";
}

export function motionCookie(preference: MotionPreference): string {
  return `${MOTION_COOKIE}=${preference}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax`;
}

/** Whether to reduce motion, given the site mode, the person's choice and the device. */
export function shouldReduceMotion(mode: MotionMode, preference: MotionPreference, deviceReduces: boolean): boolean {
  if (preference === "off") return true;
  return mode === "device" && deviceReduces;
}

export function applyMotionPreference(preference: MotionPreference): void {
  const root = document.documentElement;
  root.setAttribute("data-motion-preference", preference);
  const mode = parseMotionSetting(root.getAttribute("data-motion-mode"));
  const deviceReduces = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  root.toggleAttribute("data-reduce-motion", shouldReduceMotion(mode, preference, deviceReduces));
  document.cookie = motionCookie(preference);
}

/** Before paint: follow the device only when the site says so (and the person hasn't turned motion off). */
export const MOTION_SCRIPT = `(function(){try{var d=document.documentElement,m=window.matchMedia("(prefers-reduced-motion: reduce)");function a(){if(d.getAttribute("data-motion-preference")==="off"){d.setAttribute("data-reduce-motion","");return}d.toggleAttribute("data-reduce-motion",d.getAttribute("data-motion-mode")==="device"&&m.matches)}a();m.addEventListener("change",a)}catch(e){}})();`;
