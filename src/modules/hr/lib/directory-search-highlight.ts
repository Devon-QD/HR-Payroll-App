import {
  parseDirectoryWorkforceSearch,
  workforceCategoryBadgeLabel,
} from "@/src/modules/hr/lib/workforce-category";

export type HighlightSegment = {
  text: string;
  match: boolean;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Tokens to highlight from a People directory query. */
export function directoryHighlightTokens(query: string): string[] {
  const parsed = parseDirectoryWorkforceSearch(query);
  const tokens = new Set<string>();

  if (parsed.text) {
    for (const token of parsed.text.split(/\s+/).filter(Boolean)) {
      tokens.add(token);
    }
  }

  if (parsed.category) {
    const badge =
      workforceCategoryBadgeLabel(parsed.category) ?? "Employee";
    tokens.add(badge);

    for (const token of query.trim().split(/\s+/).filter(Boolean)) {
      if (badge.toLowerCase().startsWith(token.toLowerCase())) {
        tokens.add(token);
      }
    }
  }

  return [...tokens];
}

export function highlightQuerySegments(
  value: string,
  tokens: readonly string[],
): HighlightSegment[] {
  if (!value) {
    return [];
  }

  const unique = [
    ...new Set(
      tokens
        .map((token) => token.trim())
        .filter((token) => token.length > 0),
    ),
  ].sort((left, right) => right.length - left.length);

  if (unique.length === 0) {
    return [{ text: value, match: false }];
  }

  const regex = new RegExp(`(${unique.map(escapeRegExp).join("|")})`, "gi");
  const parts = value.split(regex);

  return parts
    .filter((part) => part.length > 0)
    .map((part) => ({
      text: part,
      match: unique.some(
        (token) => token.toLowerCase() === part.toLowerCase(),
      ),
    }));
}

export function textHasHighlight(
  value: string | null | undefined,
  tokens: readonly string[],
): boolean {
  if (!value || tokens.length === 0) {
    return false;
  }

  return highlightQuerySegments(value, tokens).some((segment) => segment.match);
}
