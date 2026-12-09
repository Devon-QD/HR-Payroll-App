/**
 * Reference normalisation for duplicate detection. The displayed reference
 * is always stored as entered; only this derived key is compared.
 *
 * - EXACT: trimmed, otherwise as typed.
 * - STANDARD (default): case-insensitive, runs of spaces collapsed.
 * - IGNORE_SEPARATORS: also ignores / - . _ and spaces, so "EC 228/2026"
 *   and "EC-228-2026" are treated as the same reference.
 */
export const NORMALIZATION_RULES = ["EXACT", "STANDARD", "IGNORE_SEPARATORS"] as const;
export type NormalizationRule = (typeof NORMALIZATION_RULES)[number];

export const NORMALIZATION_LABELS: Record<NormalizationRule, string> = {
  EXACT: "Exactly as typed",
  STANDARD: "Ignore capitals and extra spaces",
  IGNORE_SEPARATORS: "Also ignore / - . _ and spaces",
};

export function coerceNormalization(value: unknown): NormalizationRule {
  return (NORMALIZATION_RULES as readonly unknown[]).includes(value) ? (value as NormalizationRule) : "STANDARD";
}

export function normalizeReference(reference: string, rule: NormalizationRule = "STANDARD"): string {
  const trimmed = reference.trim();
  if (rule === "EXACT") return trimmed;
  const standard = trimmed.replace(/\s+/g, " ").toUpperCase();
  if (rule === "STANDARD") return standard;
  return standard.replace(/[\s/\-._]+/g, "");
}

export const INTERNAL_NAMESPACE = "INTERNAL";

export function namespaceFor(authorityId: string | null | undefined): string {
  return authorityId ? `AUTH:${authorityId}` : INTERNAL_NAMESPACE;
}

/** A displayed reference may hold letters, digits, spaces and common separators. */
export function validateDisplayedReference(reference: string): string | null {
  const trimmed = reference.trim();
  if (!trimmed) return "Enter the reference number.";
  if (trimmed.length > 80) return "A reference can be at most 80 characters.";
  if (!/^[\p{L}\p{N} /\-._()#:]+$/u.test(trimmed)) {
    return "A reference may contain letters, digits, spaces and / - . _ ( ) # :";
  }
  return null;
}
