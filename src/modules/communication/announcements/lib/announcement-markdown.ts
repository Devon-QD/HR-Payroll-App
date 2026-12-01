/**
 * Announcement rich text: a small Markdown subset, rendered to HTML with
 * EVERY character of user text escaped. No HTML the author typed ever
 * reaches the page, so the output is safe by construction (there is no
 * allow-list to get wrong).
 *
 * Supported:
 *   **bold**, *italic*, `## Heading`, `- item` / `* item`, `1. item`,
 *   [label](https://…) links (http, https and mailto only; opened in a new
 *   tab with rel="noopener noreferrer nofollow"), blank line = new paragraph,
 *   single newline = line break.
 *
 * Client-safe (no server imports): the editor preview uses the same renderer.
 */

export const ANNOUNCEMENT_BODY_MAX_LENGTH = 20_000;
export const ANNOUNCEMENT_TITLE_MAX_LENGTH = 160;

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Only absolute http(s) and mailto links survive; anything else is dropped. */
export function safeLinkHref(raw: string): string | null {
  const href = raw.trim();
  if (!/^(https?:\/\/|mailto:)/i.test(href)) return null;
  if (/[\s<>"'`]/.test(href)) return null;
  try {
    const url = new URL(href);
    if (!["http:", "https:", "mailto:"].includes(url.protocol)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Inline formatting on one line of text (already split from blocks). */
export function renderInline(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    // [label](href)
    if (text[i] === "[") {
      const close = text.indexOf("](", i + 1);
      const end = close >= 0 ? text.indexOf(")", close + 2) : -1;
      if (close > i && end > close) {
        const label = text.slice(i + 1, close);
        const href = safeLinkHref(text.slice(close + 2, end));
        if (href && label.trim()) {
          out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">${renderEmphasis(label)}</a>`;
          i = end + 1;
          continue;
        }
      }
    }
    // Plain run up to the next "[".
    const next = text.indexOf("[", i + 1);
    const stop = next === -1 ? text.length : next;
    out += renderEmphasis(text.slice(i, stop));
    i = stop;
  }
  return out;
}

function renderEmphasis(text: string): string {
  // Escape first; the markers (* and _) are not touched by escaping.
  const escaped = escapeHtml(text);
  return escaped
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?=\S)([^*]*?\S)\*(?!\*)/g, "$1<em>$2</em>");
}

type Block =
  | { kind: "p"; lines: string[] }
  | { kind: "h2"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] };

export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let current: Block | null = null;
  const flush = () => {
    if (current) blocks.push(current);
    current = null;
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^#{1,3}\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "h2", text: heading[1]! });
      continue;
    }
    const bullet = /^\s*[-*]\s+(.+)$/.exec(line);
    if (bullet) {
      if (current?.kind !== "ul") {
        flush();
        current = { kind: "ul", items: [] };
      }
      (current as { items: string[] }).items.push(bullet[1]!);
      continue;
    }
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (numbered) {
      if (current?.kind !== "ol") {
        flush();
        current = { kind: "ol", items: [] };
      }
      (current as { items: string[] }).items.push(numbered[1]!);
      continue;
    }
    if (current?.kind !== "p") {
      flush();
      current = { kind: "p", lines: [] };
    }
    (current as { lines: string[] }).lines.push(line.trim());
  }
  flush();
  return blocks;
}

/** Safe HTML for an announcement body. */
export function renderAnnouncementMarkdown(source: string): string {
  return parseBlocks(source.slice(0, ANNOUNCEMENT_BODY_MAX_LENGTH))
    .map((block) => {
      switch (block.kind) {
        case "h2":
          return `<h2>${renderInline(block.text)}</h2>`;
        case "ul":
          return `<ul>${block.items.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ul>`;
        case "ol":
          return `<ol>${block.items.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ol>`;
        default:
          return `<p>${block.lines.map(renderInline).join("<br>")}</p>`;
      }
    })
    .join("");
}

/** Plain-text excerpt (emails, previews, banners). */
export function announcementPlainText(source: string, maxLength = 200): string {
  const text = source
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/^\s*([-*]|\d+[.)])\s+/gm, "")
    .replace(/\*\*|\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}
