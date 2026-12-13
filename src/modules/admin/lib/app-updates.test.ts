import { describe, expect, it, vi } from "vitest";

import { LATEST_RELEASE_URL, RELEASED_CHANGELOG_URL, checkForNewVersion, readReleaseTag } from "./app-updates";

const NOTES = [
  { version: "v0.112.0", title: "Deleting conversations" },
  { version: "v0.99.3", title: "Rates" },
  { version: "v0.111.0", title: "Messages" },
  { version: "v0.113.0", title: "Not released yet" },
  { version: "nonsense", title: "x" },
  null,
];

function github(tag: unknown, notes: unknown = NOTES) {
  return vi.fn(async (url: string) => {
    if (url === LATEST_RELEASE_URL) return { tag };
    if (url === RELEASED_CHANGELOG_URL) {
      if (notes instanceof Error) throw notes;
      return notes;
    }
    throw new Error(`unexpected ${url}`);
  });
}

describe("checking for a new version", () => {
  it("says when the running version is the latest, without reading the notes", async () => {
    const fetchJson = github("v0.112.0");
    expect(await checkForNewVersion("0.112.0", fetchJson)).toEqual({ status: "current", running: "v0.112.0", latest: "v0.112.0" });
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it("lists only the versions between the running and the released one, newest first", async () => {
    expect(await checkForNewVersion("0.99.3", github("v0.112.0"))).toEqual({
      status: "available",
      running: "v0.99.3",
      latest: "v0.112.0",
      missing: [
        { version: "v0.112.0", title: "Deleting conversations" },
        { version: "v0.111.0", title: "Messages" },
      ],
    });
  });

  it("compares numbers, not text (0.99 is older than 0.112)", async () => {
    expect((await checkForNewVersion("0.112.0", github("v0.99.3"))).status).toBe("ahead");
  });

  it("still reports the update when the notes can't be read", async () => {
    for (const notes of [new Error("404"), { not: "a list" }]) {
      expect(await checkForNewVersion("0.111.0", github("v0.112.0", notes))).toMatchObject({ status: "available", missing: [] });
    }
  });

  it("never claims to be up to date when GitHub can't be read", async () => {
    const offline = await checkForNewVersion("0.112.0", async () => {
      throw new Error("offline");
    });
    expect(offline.status).toBe("unknown");
    expect((await checkForNewVersion("0.112.0", github("latest"))).status).toBe("unknown");
    expect((await checkForNewVersion("dev", github("v0.112.0"))).status).toBe("unknown");
  });

  it("only accepts a plain version tag", () => {
    expect(readReleaseTag({ tag: " v1.2.3 " })).toBe("v1.2.3");
    for (const bad of [null, "v1.2.3", {}, { tag: 1 }, { tag: "v1.2" }, { tag: "v1.2.3<b>" }]) expect(readReleaseTag(bad)).toBeNull();
  });
});
