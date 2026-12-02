/**
 * Release notes for "What's new" (account menu). The notes are the
 * docs/releases/vX.Y.Z.md files; only the user-facing "What's in it"
 * section is shown (deployment, rollback and verification stay internal).
 *
 * A deliberately small Markdown subset: ## / ### headings, paragraphs,
 * "-" bullets (nested by two-space indent), **bold**, *italic* and `code`.
 * Tables and HTML are dropped. Pure, so it is unit tested.
 */

export type Inline = { text: string; bold?: boolean; italic?: boolean; code?: boolean };

export type ReleaseBlock =
  | { kind: "heading"; level: 2 | 3; text: Inline[] }
  | { kind: "paragraph"; text: Inline[] }
  | { kind: "list"; items: ReleaseListItem[] };

export type ReleaseListItem = { text: Inline[]; children: ReleaseListItem[] };

/** "v0.14.0 — unified Messages, …" title line → "unified Messages, …". */
export function releaseTitle(markdown: string): string | null {
  const first = markdown.split("\n").find((line) => line.startsWith("# "));
  if (!first) return null;
  const title = first.slice(2).trim();
  const dash = title.indexOf("—");
  return dash >= 0 ? title.slice(dash + 1).trim() : title;
}

/** The "## What's in it" section (up to the next "## " heading). */
export function userFacingSection(markdown: string): string {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => /^##\s+What['’]s in it/i.test(line));
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^##\s/.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n");
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ text: text.slice(last, index) });
    const token = match[0];
    if (token.startsWith("**")) out.push({ text: token.slice(2, -2), bold: true });
    else if (token.startsWith("`")) out.push({ text: token.slice(1, -1), code: true });
    else out.push({ text: token.slice(1, -1), italic: true });
    last = index + token.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function parseReleaseMarkdown(markdown: string): ReleaseBlock[] {
  const blocks: ReleaseBlock[] = [];
  let paragraph: string[] = [];
  let list: { items: ReleaseListItem[] } | null = null;
  // Stack of [indent, siblings] for nested bullets.
  let stack: Array<[number, ReleaseListItem[]]> = [];

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ kind: "paragraph", text: parseInline(paragraph.join(" ")) });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push({ kind: "list", items: list.items });
      list = null;
      stack = [];
    }
  };

  for (const raw of markdown.split("\n")) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim() || line.trim().startsWith("|") || line.trim().startsWith("<")) {
      flushParagraph();
      if (!line.trim()) continue;
      continue;
    }
    const heading = /^(#{2,3})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({
        kind: "heading",
        level: heading[1].length === 2 ? 2 : 3,
        text: parseInline(heading[2]),
      });
      continue;
    }
    const bullet = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      const indent = bullet[1].length;
      const item: ReleaseListItem = { text: parseInline(bullet[2]), children: [] };
      if (!list) {
        list = { items: [] };
        stack = [[indent, list.items]];
      }
      while (stack.length > 1 && indent < stack[stack.length - 1][0]) stack.pop();
      const [topIndent, siblings] = stack[stack.length - 1];
      if (indent > topIndent && siblings.length) {
        const parent = siblings[siblings.length - 1];
        parent.children.push(item);
        stack.push([indent, parent.children]);
      } else {
        siblings.push(item);
      }
      continue;
    }
    if (list && /^\s+\S/.test(line)) {
      // Continuation of the previous bullet.
      const [, siblings] = stack[stack.length - 1];
      const last = siblings[siblings.length - 1];
      if (last) last.text.push(...parseInline(` ${line.trim()}`));
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  return blocks;
}

/** Sorts "v0.9.0.md" style names newest first. */
export function compareReleaseFiles(a: string, b: string): number {
  const parts = (name: string) =>
    (/^v(\d+)\.(\d+)\.(\d+)\.md$/.exec(name) ?? []).slice(1).map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i += 1) {
    if ((y[i] ?? 0) !== (x[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  }
  return 0;
}
