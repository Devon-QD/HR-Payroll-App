/**
 * Organisation code from the name the administrator types at first sign-in:
 * the initials of a multi-word name, or the first letters of a single word,
 * uppercase, 2–10 characters. "Acme Holdings Ltd" → "AHL", "Acme" → "ACME".
 */
export function organizationSetupCode(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "ORG";
  const code =
    words.length === 1 ? words[0]!.slice(0, 10) : words.map((word) => word[0]).join("").slice(0, 10);
  const upper = code.toUpperCase();
  return upper.length >= 2 ? upper : `${upper}ORG`.slice(0, 10);
}
