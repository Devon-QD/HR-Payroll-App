import { describe, expect, it } from "vitest";

import {
  DEFAULT_LOGIN_LAYOUT,
  isLoginLayout,
  LOGIN_LAYOUT_LABELS,
  LOGIN_LAYOUTS,
  parseLoginLayoutSetting,
} from "@/src/modules/appearance/lib/login-layout";

describe("login layout setting", () => {
  it("defaults to split, so nothing changes until someone picks another", () => {
    expect(DEFAULT_LOGIN_LAYOUT).toBe("split");
    expect(parseLoginLayoutSetting(undefined)).toEqual({ layout: "split", version: 0 });
    expect(parseLoginLayoutSetting(null)).toEqual({ layout: "split", version: 0 });
    expect(parseLoginLayoutSetting("backdrop")).toEqual({ layout: "split", version: 0 });
  });

  it("keeps a known layout and its version", () => {
    expect(parseLoginLayoutSetting({ layout: "backdrop", version: 3 })).toEqual({ layout: "backdrop", version: 3 });
    expect(parseLoginLayoutSetting({ layout: "gradient" })).toEqual({ layout: "gradient", version: 0 });
  });

  it("ignores unknown layouts", () => {
    expect(parseLoginLayoutSetting({ layout: "carousel", version: 2 }).layout).toBe("split");
    expect(isLoginLayout("carousel")).toBe(false);
    expect(isLoginLayout(1)).toBe(false);
    for (const layout of LOGIN_LAYOUTS) expect(isLoginLayout(layout)).toBe(true);
  });

  it("labels every layout", () => {
    for (const layout of LOGIN_LAYOUTS) {
      expect(LOGIN_LAYOUT_LABELS[layout].name.length).toBeGreaterThan(0);
      expect(LOGIN_LAYOUT_LABELS[layout].hint.length).toBeGreaterThan(0);
    }
  });
});
