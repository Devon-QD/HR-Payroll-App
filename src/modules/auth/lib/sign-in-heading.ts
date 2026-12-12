const GENERIC_NAMES = new Set(["org", "organization"]);

/** Visible sign-in heading. A placeholder organisation name stays "Sign in". */
export function signInHeading(organizationName: string | null | undefined): string {
  const name = organizationName?.trim() ?? "";
  if (!name || GENERIC_NAMES.has(name.toLowerCase())) return "Sign in";
  return `Sign in to ${name}`;
}
