import { describe, expect, it } from "vitest";

import { detectLogoType, parseOrgLogoSetting } from "@/src/modules/appearance/lib/org-logo";

describe("organisation logo", () => {
  it("recognises PNG, JPEG and WebP by their first bytes, and nothing else", () => {
    expect(detectLogoType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe("image/png");
    expect(detectLogoType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectLogoType(new TextEncoder().encode("RIFF\x00\x00\x00\x00WEBPVP8 "))).toBe("image/webp");
    expect(detectLogoType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(detectLogoType(new Uint8Array([]))).toBeNull();
  });

  it("reads only a complete setting", () => {
    // Logos saved before v0.49.0 have no tile flag: shown as uploaded (transparent).
    expect(parseOrgLogoSetting({ mime: "image/png", data: "AAA", version: 2 })).toEqual({ mime: "image/png", data: "AAA", version: 2, tile: false });
    expect(parseOrgLogoSetting({ mime: "image/png", data: "AAA", version: 3, tile: true })?.tile).toBe(true);
    expect(parseOrgLogoSetting({ mime: "image/svg+xml", data: "AAA", version: 2 })).toBeNull();
    expect(parseOrgLogoSetting(null)).toBeNull();
  });
});
