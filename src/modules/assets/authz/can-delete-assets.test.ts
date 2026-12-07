import { describe, expect, it } from "vitest";

import { canDeleteAssets } from "@/src/modules/assets/authz/can-delete-assets";

const caps = (permissions: string[]) => ({ can: (code: string) => permissions.includes(code) });

describe("canDeleteAssets", () => {
  it("allows asset administrators", () => {
    expect(canDeleteAssets(caps(["assets.manage"]))).toBe(true);
  });

  it("refuses view-only users", () => {
    expect(canDeleteAssets(caps(["assets.view"]))).toBe(false);
    expect(canDeleteAssets(caps([]))).toBe(false);
  });
});
