import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  compareReleaseFiles,
  parseInline,
  parseReleaseMarkdown,
  releaseTitle,
  userFacingSection,
} from "./parse";

const SAMPLE = `# v9.9.9 — faster things

| | |
|---|---|
| Branch | \`release/v9.9.9\` |

## What's in it

**Messages**
- One list for **everything**.
- Filters:
  - All
  - Direct
- Help requests update *live*.

Plain paragraph with \`code\`.

## After deploying

- internal step
`;

describe("release notes", () => {
  it("reads the title after the dash", () => {
    expect(releaseTitle(SAMPLE)).toBe("faster things");
  });

  it("keeps only the What's in it section (no tables, deploy steps)", () => {
    const section = userFacingSection(SAMPLE);
    expect(section).toContain("One list");
    expect(section).not.toContain("internal step");
    expect(section).not.toContain("Branch");
  });

  it("parses paragraphs, nested bullets and inline marks", () => {
    const blocks = parseReleaseMarkdown(userFacingSection(SAMPLE));
    expect(blocks.map((b) => b.kind)).toEqual(["paragraph", "list", "paragraph"]);
    const list = blocks[1];
    if (list.kind !== "list") throw new Error("expected list");
    expect(list.items).toHaveLength(3);
    expect(list.items[1].children.map((c) => c.text[0].text)).toEqual(["All", "Direct"]);
    expect(parseInline("a **b** `c` *d*")).toEqual([
      { text: "a " },
      { text: "b", bold: true },
      { text: " " },
      { text: "c", code: true },
      { text: " " },
      { text: "d", italic: true },
    ]);
  });

  it("sorts release files newest first", () => {
    expect(["v0.9.0.md", "v0.14.0.md", "v0.12.1.md"].sort(compareReleaseFiles)).toEqual([
      "v0.14.0.md",
      "v0.12.1.md",
      "v0.9.0.md",
    ]);
  });

  it("the v0.14.0 notes have a What's in it section", () => {
    const dir = path.resolve(__dirname, "../../../docs/releases");
    const latest = readFileSync(path.join(dir, "v0.14.0.md"), "utf8");
    expect(parseReleaseMarkdown(userFacingSection(latest)).length).toBeGreaterThan(3);
  });
});
