import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  buildChangelog,
  changelogShown,
  parseDeploymentLog,
  parseReleaseNote,
  visibleChangelog,
} from "@/src/modules/admin/lib/changelog";
import { CHANGELOG_GENERATED_PATH, changelogFromRepo } from "@/src/modules/admin/lib/changelog-sources";

const NOTE = `# v1.2.0 — Better things

| | |
|---|---|
| Branch | \`release/v1.2.0\` |

## What's in it

**Leave**
- Approvers see **days left**.
  - Nested detail.
- Second point
  continued on the next line.

A closing paragraph.

## Rollback

Redeploy v1.1.0.
`;

const LOG = `| Version | Date | Commit | Notes |
|---|---|---|---|
| v1.1.0 | 2026-11-30 | \`abc\` | ok |
| v1.2.0 | 2026-12-01 | \`def\` | ok |
| v1.3.0 (candidate) | 2026-12-02 | \`release/v1.3.0\` | not yet |
| v1.2.1 (candidate, shipped in v1.3.0) | 2026-12-02 | \`x\` | folded |
`;

describe("changelog", () => {
  it("keeps the user-facing sections only, with lists, nesting and sub-headings", () => {
    const note = parseReleaseNote(NOTE)!;
    expect(note.version).toBe("v1.2.0");
    expect(note.title).toBe("Better things");
    expect(note.sections.map((s) => s.heading)).toEqual(["What's in it"]);
    const [heading, list, paragraph] = note.sections[0]!.blocks;
    expect(heading).toEqual({ type: "subheading", text: "Leave" });
    expect(list).toMatchObject({
      type: "list",
      items: [
        { text: "Approvers see **days left**.", children: [{ text: "Nested detail." }] },
        { text: "Second point continued on the next line." },
      ],
    });
    expect(paragraph).toEqual({ type: "paragraph", text: "A closing paragraph." });
  });

  it("reads a title after a colon as well as a dash", () => {
    const note = parseReleaseNote(NOTE.replace(/^# v1\.2\.0 [—–-] /m, "# v1.2.0: "))!;
    expect(note.version).toBe("v1.2.0");
    expect(note.title).toBe("Better things");
  });

  it("lists live versions newest first; the running candidate shows too", () => {
    const rows = parseDeploymentLog(LOG);
    expect([...rows.entries()]).toEqual([
      ["v1.1.0", { date: "2026-11-30", live: true }],
      ["v1.2.0", { date: "2026-12-01", live: true }],
      ["v1.3.0", { date: "2026-12-02", live: false }],
    ]);
    const older = NOTE.replace("v1.2.0 — Better things", "v1.1.0 — First");
    const candidate = NOTE.replace("v1.2.0 — Better things", "v1.3.0 — Soon");
    const entries = buildChangelog({ notes: [older, NOTE, candidate], deploymentLog: LOG });
    expect(entries.map((e) => e.version)).toEqual(["v1.3.0", "v1.2.0", "v1.1.0"]);
    expect(visibleChangelog(entries, "1.2.0").map((e) => e.version)).toEqual(["v1.2.0", "v1.1.0"]);
    expect(visibleChangelog(entries, "1.3.0").map((e) => e.version)).toEqual(["v1.3.0", "v1.2.0", "v1.1.0"]);
  });

  it("lists 20 versions at a time, however the address asks", () => {
    expect([undefined, "abc", "0", "-5", "20"].map((show) => changelogShown(show, 278))).toEqual([20, 20, 20, 20, 20]);
    expect([changelogShown("40", 278), changelogShown("41", 278), changelogShown("9999", 278)]).toEqual([40, 60, 278]);
    expect(changelogShown(undefined, 7)).toBe(7);
  });

  it("the generated file matches the release notes (run scripts/build-changelog.ts)", () => {
    const root = process.cwd();
    const onDisk = JSON.parse(readFileSync(join(root, CHANGELOG_GENERATED_PATH), "utf8"));
    expect(onDisk).toEqual(changelogFromRepo(root));
  });
});
