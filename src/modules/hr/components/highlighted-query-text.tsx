import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  highlightQuerySegments,
  textHasHighlight,
} from "@/src/modules/hr/lib/directory-search-highlight";
import { workforceCategoryBadgeLabel } from "@/src/modules/hr/lib/workforce-category";

const MARK_CLASS =
  "rounded-sm bg-amber-600 px-0.5 text-amber-50 dark:bg-amber-500 dark:text-amber-950";

export function HighlightedQueryText({
  text,
  tokens,
  className,
}: {
  text: string;
  tokens: readonly string[];
  className?: string;
}) {
  const segments = highlightQuerySegments(text, tokens);

  if (segments.length === 0) {
    return null;
  }

  if (segments.every((segment) => !segment.match)) {
    return <>{text}</>;
  }

  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? (
          <mark key={`${segment.text}-${index}`} className={cn(MARK_CLASS, className)}>
            {segment.text}
          </mark>
        ) : (
          <span key={`${segment.text}-${index}`}>{segment.text}</span>
        ),
      )}
    </>
  );
}

/** Category badge — shown for non-employees, or Employee when that is the match. */
export function HighlightedCategoryBadge({
  category,
  tokens,
}: {
  category: string;
  tokens: readonly string[];
}) {
  const label =
    workforceCategoryBadgeLabel(category) ??
    (textHasHighlight("Employee", tokens) ? "Employee" : null);

  if (!label) {
    return null;
  }

  return (
    <Badge
      variant="secondary"
      className={
        textHasHighlight(label, tokens)
          ? "ring-1 ring-amber-700 dark:ring-amber-500"
          : undefined
      }
    >
      <HighlightedQueryText text={label} tokens={tokens} />
    </Badge>
  );
}
