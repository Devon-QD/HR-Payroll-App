import { describe, expect, it } from "vitest";

import {
  directoryHighlightTokens,
  highlightQuerySegments,
} from "@/src/modules/hr/lib/directory-search-highlight";

describe("directory search highlight", () => {
  it("highlights a partial position or department token", () => {
    expect(highlightQuerySegments("Manager", ["man"])).toEqual([
      { text: "Man", match: true },
      { text: "ager", match: false },
    ]);
  });

  it("includes leftover name tokens and category labels", () => {
    expect(directoryHighlightTokens("board smith")).toEqual(
      expect.arrayContaining(["smith", "Board", "board"]),
    );
    expect(directoryHighlightTokens("emp")).toEqual(
      expect.arrayContaining(["Employee", "emp"]),
    );
    expect(directoryHighlightTokens("jane")).toEqual(["jane"]);
  });
});
