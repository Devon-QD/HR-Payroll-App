import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

// Production shows this tag as its build, and the in-app update check reads the new version from it.
it("release.json names the version in package.json", () => {
  const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
  expect(read("release.json")).toEqual({ tag: `v${read("package.json").version}` });
  expect(read("package-lock.json").version).toBe(read("package.json").version);
});
