import { describe, expect, it } from "vitest";

import { estimateEdgeColour, hexToRgb, replacePlainBackground } from "./photo-background";

function image(width: number, height: number, paint: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

const px = (img: { data: Uint8ClampedArray; width: number }, x: number, y: number) => {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};

describe("replacePlainBackground", () => {
  // 40×40: a slightly noisy green wall, a "person" block in the middle
  // (skin tone) whose centre has a patch of wall-green (e.g. a shirt
  // print) that is NOT connected to the edge.
  const paint = (x: number, y: number): [number, number, number] => {
    const inPerson = x >= 10 && x < 30 && y >= 8;
    const inPatch = x >= 17 && x < 23 && y >= 18 && y < 24;
    if (inPatch) return [60, 170, 70];
    if (inPerson) return [198, 140, 110];
    return [60 + ((x + y) % 5), 170, 70];
  };

  it("recolours only the edge-connected plain background", () => {
    const img = image(40, 40, paint);
    const share = replacePlainBackground(img, hexToRgb("#F2F4F7"), 40);
    expect(px(img, 0, 0)).toEqual([242, 244, 247]);
    expect(px(img, 39, 5)).toEqual([242, 244, 247]);
    expect(share).toBeGreaterThan(0.4);
  });

  it("never changes the person, even pixels that match the backdrop colour", () => {
    const original = image(40, 40, paint);
    const img = image(40, 40, paint);
    replacePlainBackground(img, hexToRgb("#FFFFFF"), 40);
    for (let y = 8; y < 40; y++) {
      for (let x = 10; x < 30; x++) {
        expect(px(img, x, y)).toEqual(px(original, x, y));
      }
    }
  });

  it("estimates the backdrop from the outer ring", () => {
    const img = image(20, 20, paint);
    const edge = estimateEdgeColour(img.data, img.width, img.height);
    expect(edge.g).toBe(170);
  });
});
