import { describe, expect, it } from "vitest";

import {
  backdropOverlayOpacity,
  backdropPosition,
  overlayOnFullBleed,
  DEFAULT_BACKDROP_STYLE,
  detectBackdropType,
  parseLoginBackdropSetting,
} from "@/src/modules/appearance/lib/login-backdrop";

describe("login backdrop setting", () => {
  it("defaults to the illustration with a light overlay", () => {
    const parsed = parseLoginBackdropSetting(undefined);
    expect(parsed.image).toBeNull();
    expect(parsed).toMatchObject(DEFAULT_BACKDROP_STYLE);
    expect(parsed.version).toBe(0);
  });

  it("keeps a valid image and ignores unknown values", () => {
    const parsed = parseLoginBackdropSetting({
      version: 3,
      overlay: "strong",
      tone: "purple",
      focus: "left",
      image: { mime: "image/jpeg", data: "AAAA" },
    });
    expect(parsed).toMatchObject({ version: 3, overlay: "strong", tone: "brand", focus: "left" });
    expect(parsed.image?.mime).toBe("image/jpeg");
  });

  it("keeps the sign-in background and leaves Home plain for settings saved before the switches", () => {
    const image = { mime: "image/jpeg", data: "AAAA" };
    expect(parseLoginBackdropSetting({ version: 2, image })).toMatchObject({ showOnSignIn: true, showOnHome: false });
    const chosen = parseLoginBackdropSetting({ image, showOnSignIn: false, showOnHome: true });
    expect(chosen).toMatchObject({ showOnSignIn: false, showOnHome: true });
    // Switching off never drops the stored image.
    expect(chosen.image?.data).toBe("AAAA");
    expect(parseLoginBackdropSetting({ showOnSignIn: "no", showOnHome: 1 })).toMatchObject({ showOnSignIn: true, showOnHome: false });
  });

  it("rejects SVG or unknown image types", () => {
    expect(parseLoginBackdropSetting({ image: { mime: "image/svg+xml", data: "PHN2Zz4=" } }).image).toBeNull();
    expect(detectBackdropType(new TextEncoder().encode("<svg xmlns"))).toBeNull();
    expect(detectBackdropType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
  });

  it("maps focus and overlay to CSS", () => {
    expect(backdropPosition("left")).toBe("left center");
    expect(backdropOverlayOpacity("none")).toBe(0);
    expect(backdropOverlayOpacity("strong")).toBeGreaterThan(backdropOverlayOpacity("light"));
    expect(overlayOnFullBleed("strong")).toBe("light");
    expect(overlayOnFullBleed("light")).toBe("light");
    expect(overlayOnFullBleed("none")).toBe("none");
  });
});
