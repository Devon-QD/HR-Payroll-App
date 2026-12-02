import { describe, expect, it } from "vitest";
import { formatBuildLabel } from "./app.config";

describe("formatBuildLabel", () => {
  it("shows version and commit for a git build", () => {
    expect(formatBuildLabel("0.11.0", "ab11194")).toBe("v0.11.0 · ab11194");
  });
  it("does not repeat the version when the commit is the release tag", () => {
    expect(formatBuildLabel("0.11.0", "v0.11.0")).toBe("v0.11.0");
    expect(formatBuildLabel("0.11.0", "v0.11.0-rc1")).toBe("v0.11.0");
  });
  it("shows just the version when the commit is unknown", () => {
    expect(formatBuildLabel("0.11.0", "unknown")).toBe("v0.11.0");
    expect(formatBuildLabel("0.11.0", undefined)).toBe("v0.11.0");
  });
});
