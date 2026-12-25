/**
 * Changelog for Settings → What's new, built from the release notes in
 * `docs/releases/v*.md` and the deployment log in `deploy/RELEASING.md`.
 *
 * Versions that reached production (a dated row in the log whose version
 * cell is the plain version) are listed; a plain "(candidate)" row is kept
 * too, flagged not live, so the page can show the version being released
 * once it runs (see `visibleChangelog`). Only
 * only their user-facing sections ("What's in it" and friends); branches,
 * verification, migrations, rollback and owner steps stay in the repo.
 *
 * `scripts/build-changelog.ts` writes the result to
 * `src/modules/admin/data/changelog.generated.json`; a unit test fails when
 * that file is out of date with the notes.
 */

export type ChangelogInline = string;

export type ChangelogBlock =
  | { type: "subheading"; text: ChangelogInline }
  | { type: "paragraph"; text: ChangelogInline }
  | { type: "list"; ordered: boolean; items: ChangelogListItem[] };

export type ChangelogListItem = { text: ChangelogInline; children: ChangelogListItem[] };

export type ChangelogSection = { heading: string; blocks: ChangelogBlock[] };

export type ChangelogEntry = {
  version: string;
  title: string;
  /** Deployment date, or the date the candidate was prepared. */
  deployedOn: string;
  /** False for a candidate not yet recorded as deployed: shown only when it is the running version. */
  live: boolean;
  sections: ChangelogSection[];
};

/** Sections people using the app care about. */
const USER_SECTIONS = /^(what'?s in it|what changed|what changes|small fixes)\b/i;

const VERSION_RE = /^v(\d+)\.(\d+)\.(\d+)$/;

export function compareVersionsDesc(a: string, b: string): number {
  const pa = VERSION_RE.exec(a)?.slice(1).map(Number) ?? [0, 0, 0];
  const pb = VERSION_RE.exec(b)?.slice(1).map(Number) ?? [0, 0, 0];
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pb[i]! - pa[i]!;
  }
  return 0;
}

/** version → date and whether it is recorded as deployed. */
export function parseDeploymentLog(markdown: string): Map<string, { date: string; live: boolean }> {
  const rows = new Map<string, { date: string; live: boolean }>();
  for (const line of markdown.split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    // ["", version, date, commit, notes, ""]
    if (cells.length < 4) continue;
    const label = cells[1] ?? "";
    const date = cells[2] ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const version = /^(v\d+\.\d+\.\d+)\b/.exec(label)?.[1];
    if (!version) continue;
    if (VERSION_RE.test(label)) rows.set(version, { date, live: true });
    // A plain candidate may be the one being released; "shipped in vX" never runs on its own.
    else if (/\(candidate\)$/.test(label) && !rows.get(version)?.live) rows.set(version, { date, live: false });
  }
  return rows;
}

function parseBlocks(lines: string[]): ChangelogBlock[] {
  const blocks: ChangelogBlock[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: ChangelogListItem[] } | null = null;
  // Stack of [indent, item] for nested bullets.
  let stack: { indent: number; item: ChangelogListItem }[] = [];

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push({ type: "list", ordered: list.ordered, items: list.items });
    list = null;
    stack = [];
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    const bullet = /^(\s*)(?:[-*]|(\d+)\.)\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      const indent = bullet[1]!.length;
      const ordered = Boolean(bullet[2]);
      const item: ChangelogListItem = { text: bullet[3]!, children: [] };
      if (!list || (stack.length === 0 && list.ordered !== ordered)) {
        flushList();
        list = { ordered, items: [] };
      }
      while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop();
      if (stack.length) stack[stack.length - 1]!.item.children.push(item);
      else list.items.push(item);
      stack.push({ indent, item });
      continue;
    }
    // Continuation of a list item (indented, no bullet).
    if (list && /^\s{2,}\S/.test(line) && stack.length) {
      const top = stack[stack.length - 1]!.item;
      top.text = `${top.text} ${line.trim()}`;
      continue;
    }
    flushList();
    const heading = /^#{3,6}\s+(.*)$/.exec(line) ?? /^\*\*([^*]+)\*\*\s*(.*)$/.exec(line);
    if (heading && (line.startsWith("#") || !heading[2])) {
      flushParagraph();
      blocks.push({ type: "subheading", text: heading[1]!.trim() });
      continue;
    }
    if (/^\s*\|/.test(line)) continue; // tables stay in the repo notes
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  return blocks;
}

export function parseReleaseNote(markdown: string): {
  version: string;
  title: string;
  sections: ChangelogSection[];
} | null {
  const lines = markdown.split("\n");
  const titleLine = lines.find((line) => line.startsWith("# "));
  // "# v1.2.0 — Title" or "# v1.2.0: Title".
  const match = titleLine ? /^#\s+(v\d+\.\d+\.\d+)\s*(?:[—–:-]\s*(.*))?$/.exec(titleLine) : null;
  if (!match) return null;
  const sections: ChangelogSection[] = [];
  let current: { heading: string; lines: string[] } | null = null;
  for (const line of lines) {
    const h2 = /^##\s+(.*)$/.exec(line);
    if (h2) {
      if (current && USER_SECTIONS.test(current.heading)) {
        sections.push({ heading: current.heading, blocks: parseBlocks(current.lines) });
      }
      current = { heading: h2[1]!.trim(), lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current && USER_SECTIONS.test(current.heading)) {
    sections.push({ heading: current.heading, blocks: parseBlocks(current.lines) });
  }
  const title = (match[2] ?? "").trim();
  return {
    version: match[1]!,
    // "release candidate (not deployed)" was the working title, not a summary.
    title: /^release candidate/i.test(title) ? "" : title.charAt(0).toUpperCase() + title.slice(1),
    sections,
  };
}

export function buildChangelog(input: {
  notes: string[];
  deploymentLog: string;
}): ChangelogEntry[] {
  const deployed = parseDeploymentLog(input.deploymentLog);
  const entries: ChangelogEntry[] = [];
  for (const note of input.notes) {
    const parsed = parseReleaseNote(note);
    if (!parsed) continue;
    const row = deployed.get(parsed.version);
    if (!row || parsed.sections.length === 0) continue;
    entries.push({ ...parsed, deployedOn: row.date, live: row.live });
  }
  return entries.sort((a, b) => compareVersionsDesc(a.version, b.version));
}

/** What the page lists: everything live, plus the running version if it is still a candidate in the log. */
export function visibleChangelog(entries: readonly ChangelogEntry[], runningVersion: string | null): ChangelogEntry[] {
  return entries.filter((entry) => entry.live || (runningVersion !== null && entry.version === `v${runningVersion}`));
}

/** Versions on the What's new page at first, and added by each "Show older versions". */
export const CHANGELOG_PAGE_SIZE = 20;

/** How many versions to list for `?show=`: whole steps of the page size, never fewer than one. */
export function changelogShown(show: string | string[] | undefined, total: number): number {
  const asked = Number(Array.isArray(show) ? show[0] : show);
  const steps = Number.isFinite(asked) ? Math.max(1, Math.ceil(asked / CHANGELOG_PAGE_SIZE)) : 1;
  return Math.min(total, steps * CHANGELOG_PAGE_SIZE);
}
