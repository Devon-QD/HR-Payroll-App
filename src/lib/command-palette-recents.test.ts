import { describe, expect, it } from "vitest";

import {
  parsePaletteRecents,
  pushPaletteRecent,
  serializePaletteRecents,
  type PaletteRecentItem,
} from "./command-palette-recents";

const sample: PaletteRecentItem = {
  id: "nav-/people",
  label: "People",
  href: "/people",
  anyOf: ["people.directory.view"],
};

describe("command-palette-recents", () => {
  it("round-trips scoped by user", () => {
    const raw = serializePaletteRecents("u1", [sample]);
    expect(parsePaletteRecents(raw, "u1")).toEqual([sample]);
    expect(parsePaletteRecents(raw, "u2")).toEqual([]);
  });

  it("dedupes by href and keeps newest first", () => {
    const first: PaletteRecentItem = {
      id: "a",
      label: "A",
      href: "/a",
    };
    const second: PaletteRecentItem = {
      id: "b",
      label: "B",
      href: "/b",
    };
    const again: PaletteRecentItem = {
      id: "a2",
      label: "A again",
      href: "/a",
    };
    expect(pushPaletteRecent([first, second], again)).toEqual([
      again,
      second,
    ]);
  });

  it("rejects unsafe hrefs", () => {
    const raw = JSON.stringify({
      u: "u1",
      items: [{ id: "x", label: "X", href: "https://evil.example" }],
    });
    expect(parsePaletteRecents(raw, "u1")).toEqual([]);
  });
});
