/**
 * Position authority is a title level, separate from the department and from
 * who the seat reports to. The stored position title stays the chart label.
 */

export const POSITION_AUTHORITIES = [
  "NONE",
  "JUNIOR",
  "SENIOR",
  "MANAGER",
  "GENERAL_MANAGER",
] as const;

export type PositionAuthority = (typeof POSITION_AUTHORITIES)[number];

export function isPositionAuthority(value: unknown): value is PositionAuthority {
  return (
    typeof value === "string" &&
    (POSITION_AUTHORITIES as readonly string[]).includes(value)
  );
}

export function positionAuthorityLabel(authority: PositionAuthority): string {
  switch (authority) {
    case "NONE":
      return "No authority title";
    case "JUNIOR":
      return "Junior";
    case "SENIOR":
      return "Senior";
    case "MANAGER":
      return "Manager";
    case "GENERAL_MANAGER":
      return "General Manager";
  }
}

/** Chart label from the role words and the authority level. */
export function composePositionTitle(
  authority: PositionAuthority,
  role: string,
): string {
  const trimmed = role.trim().replace(/\s+/g, " ");

  switch (authority) {
    case "NONE":
      return trimmed;
    case "JUNIOR":
      return /^junior\b/i.test(trimmed) ? trimmed : `Junior ${trimmed}`.trim();
    case "SENIOR":
      return /^senior\b/i.test(trimmed) ? trimmed : `Senior ${trimmed}`.trim();
    case "MANAGER":
      return trimmed.length === 0 ? "Manager" : trimmed;
    case "GENERAL_MANAGER":
      return trimmed.length === 0 ? "General Manager" : trimmed;
  }
}

/** Role words to show when editing a position that already has a title. */
export function roleFromPosition(
  authority: PositionAuthority,
  title: string,
): string {
  const trimmed = title.trim();
  if (authority === "JUNIOR") {
    return trimmed.replace(/^junior\s+/i, "");
  }
  if (authority === "SENIOR") {
    return trimmed.replace(/^senior\s+/i, "");
  }
  if (authority === "MANAGER" && /^manager$/i.test(trimmed)) {
    return "";
  }
  if (authority === "GENERAL_MANAGER" && /^general manager$/i.test(trimmed)) {
    return "";
  }
  return trimmed;
}

export function inferPositionAuthority(title: string): PositionAuthority {
  const trimmed = title.trim();
  if (/^general manager\b/i.test(trimmed)) {
    return "GENERAL_MANAGER";
  }
  if (/^senior\b/i.test(trimmed)) {
    return "SENIOR";
  }
  if (/^junior\b/i.test(trimmed)) {
    return "JUNIOR";
  }
  if (/^manager$/i.test(trimmed)) {
    return "MANAGER";
  }
  return "NONE";
}
