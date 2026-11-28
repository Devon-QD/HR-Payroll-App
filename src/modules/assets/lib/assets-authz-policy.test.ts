import { describe, expect, it } from "vitest";

import {
  canAccessAssetsRegister,
  canAccessEssAssetDetail,
  canMutateAssets,
  exportAccessStatus,
  requiredCapabilitiesForSurface,
} from "@/src/modules/assets/lib/assets-authz-policy";

describe("assets authZ policy (A1-01 / A1-10)", () => {
  it("requires view|manage for register, detail, and export", () => {
    expect(requiredCapabilitiesForSurface("register")).toEqual([
      "assets.view",
      "assets.manage",
    ]);
    expect(requiredCapabilitiesForSurface("detail")).toEqual([
      "assets.view",
      "assets.manage",
    ]);
    expect(requiredCapabilitiesForSurface("export")).toEqual([
      "assets.view",
      "assets.manage",
    ]);
  });

  it("requires manage for mutations", () => {
    expect(requiredCapabilitiesForSurface("mutate")).toEqual(["assets.manage"]);
    expect(canMutateAssets((code) => code === "assets.view")).toBe(false);
    expect(canMutateAssets((code) => code === "assets.manage")).toBe(true);
  });

  it("denies register access without view or manage", () => {
    expect(canAccessAssetsRegister(() => false)).toBe(false);
    expect(
      canAccessAssetsRegister((...codes) => codes.includes("assets.view")),
    ).toBe(true);
  });

  it("scopes ESS detail to the session employee only", () => {
    expect(
      canAccessEssAssetDetail({
        hasProfileViewOwn: true,
        sessionEmployeeId: "e1",
        assetAssignedEmployeeId: "e1",
      }),
    ).toBe(true);
    expect(
      canAccessEssAssetDetail({
        hasProfileViewOwn: true,
        sessionEmployeeId: "e1",
        assetAssignedEmployeeId: "e2",
      }),
    ).toBe(false);
    expect(
      canAccessEssAssetDetail({
        hasProfileViewOwn: false,
        sessionEmployeeId: "e1",
        assetAssignedEmployeeId: "e1",
      }),
    ).toBe(false);
  });

  it("maps export deny paths to 401/403/404", () => {
    expect(
      exportAccessStatus({
        featureEnabled: false,
        authenticated: true,
        canViewOrManage: true,
      }),
    ).toBe(404);
    expect(
      exportAccessStatus({
        featureEnabled: true,
        authenticated: false,
        canViewOrManage: false,
      }),
    ).toBe(401);
    expect(
      exportAccessStatus({
        featureEnabled: true,
        authenticated: true,
        canViewOrManage: false,
      }),
    ).toBe(403);
    expect(
      exportAccessStatus({
        featureEnabled: true,
        authenticated: true,
        canViewOrManage: true,
      }),
    ).toBe(200);
  });
});
