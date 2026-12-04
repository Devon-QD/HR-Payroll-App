/**
 * Sign-in page layout (Settings → Appearance). One domain setting of its
 * own, beside the sign-in background, so changing the layout never touches
 * the uploaded image. No row = "split", the layout before this setting.
 * Client-safe and pure.
 */

export const LOGIN_LAYOUT_SETTING_CODE = "ui.login_layout";

export const LOGIN_LAYOUTS = ["split", "backdrop", "gradient"] as const;
export type LoginLayout = (typeof LOGIN_LAYOUTS)[number];

export const DEFAULT_LOGIN_LAYOUT: LoginLayout = "split";

export const LOGIN_LAYOUT_LABELS: Record<LoginLayout, { name: string; hint: string }> = {
  split: {
    name: "Split",
    hint: "The background on one side, the form on the other. On phones the background is a short banner.",
  },
  backdrop: {
    name: "Full background",
    hint: "The background fills the screen and the form floats on a card in the centre.",
  },
  gradient: {
    name: "Minimal",
    hint: "A centred card on a soft wash of your organisation colours. Leaves the background image out.",
  },
};

export type LoginLayoutSetting = { layout: LoginLayout; version: number };

export function isLoginLayout(value: unknown): value is LoginLayout {
  return typeof value === "string" && (LOGIN_LAYOUTS as readonly string[]).includes(value);
}

export function parseLoginLayoutSetting(value: unknown): LoginLayoutSetting {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    layout: isLoginLayout(row.layout) ? row.layout : DEFAULT_LOGIN_LAYOUT,
    version: typeof row.version === "number" ? row.version : 0,
  };
}
