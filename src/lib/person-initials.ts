/**
 * Two-letter initials for identity avatars (People / Me chrome).
 */
export function personInitials(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
): string {
  const first = firstName?.trim().charAt(0) ?? "";
  const last = lastName?.trim().charAt(0) ?? "";
  const initials = `${first}${last}`.toUpperCase();
  return initials || "?";
}

/** Initials from a display name when structured names are unavailable. */
export function personInitialsFromDisplayName(
  displayName: string | null | undefined,
): string {
  const parts = (displayName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.charAt(0).toUpperCase() || "?";
  return personInitials(parts[0], parts[parts.length - 1]);
}
