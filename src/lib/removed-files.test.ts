import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/** deploy/removed-files.txt is deleted from every image build; see scripts/build-removed-files.mjs. */
const listed = readFileSync("deploy/removed-files.txt", "utf8").split("\n").filter(Boolean);

describe("files removed from the app", () => {
  it("never lists a file the app still has (the build would delete it)", () => {
    expect(listed.filter((file) => existsSync(file))).toEqual([]);
  });

  it("lists plain paths inside the app only", () => {
    expect(listed.filter((file) => file.startsWith("/") || file.split("/").includes("..") || file.startsWith("prisma/"))).toEqual([]);
  });

  it("is up to date with the latest commits (run npm run changelog)", () => {
    let deleted: string[];
    try {
      deleted = execFileSync("git", ["-c", "core.quotePath=false", "log", "-200", "--no-renames", "--diff-filter=D", "--name-only", "--format=", "--", "app", "src", "components", "lib", "public"], { encoding: "utf8" }).split("\n").filter(Boolean);
    } catch {
      return; // not a git checkout
    }
    const known = new Set(listed);
    expect([...new Set(deleted)].filter((file) => !existsSync(file) && !known.has(file))).toEqual([]);
  });
});
