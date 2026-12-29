/**
 * How a kind of stock is given out. Pens and paper: staff just take it, and a
 * quick count shows what was used. Everything else: record who gets it.
 * Set on a category; empty means the same as its parent. Pure, client-safe.
 */
export const ISSUE_STYLES = ["SELF_SERVE", "RECORDED"] as const;
export type IssueStyle = (typeof ISSUE_STYLES)[number];

export const ISSUE_STYLE_LABELS: Record<IssueStyle, string> = {
  SELF_SERVE: "Staff just take it",
  RECORDED: "Record who gets it",
};

/** Who stock used up between counts went to, in every report. */
export const SELF_SERVE_RECIPIENT = "Staff, taken as needed";

export function isIssueStyle(value: unknown): value is IssueStyle {
  return typeof value === "string" && (ISSUE_STYLES as readonly string[]).includes(value);
}

export type IssueStyleNode = { id: string; parentId: string | null; issueStyle: string | null };

/** The category's own choice, else its nearest parent's, else recorded as today. */
export function issueStyleOf(categoryId: string | null, nodes: readonly IssueStyleNode[]): IssueStyle {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  let current = categoryId ? byId.get(categoryId) : undefined;
  while (current && !seen.has(current.id)) {
    if (isIssueStyle(current.issueStyle)) return current.issueStyle;
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return "RECORDED";
}

export function selfServeCategoryIds(nodes: readonly IssueStyleNode[]): string[] {
  return nodes.filter((node) => issueStyleOf(node.id, nodes) === "SELF_SERVE").map((node) => node.id);
}
