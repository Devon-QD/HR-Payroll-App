import { deflateSync } from "node:zlib";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  ProfilePhotoRejectedError,
  renderProfilePhotoVariant,
  sanitizeProfilePhoto,
  sniffProfilePhotoMime,
} from "./profile-photo-image";

function photo(width: number, height: number, format: "jpeg" | "png" | "webp" = "jpeg") {
  return sharp({
    create: { width, height, channels: 3, background: { r: 120, g: 90, b: 60 } },
  })
    .toFormat(format)
    .toBuffer();
}

/** CRC32 for PNG chunks. */
function crc32(bytes: Buffer): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
}

/** A tiny PNG whose header claims a huge image (decompression bomb shape). */
function bombPng(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // greyscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.alloc(1024))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("sniffProfilePhotoMime", () => {
  it("reads the type from the bytes, not a name", async () => {
    expect(sniffProfilePhotoMime(await photo(10, 10, "jpeg"))).toBe("image/jpeg");
    expect(sniffProfilePhotoMime(await photo(10, 10, "png"))).toBe("image/png");
    expect(sniffProfilePhotoMime(await photo(10, 10, "webp"))).toBe("image/webp");
    expect(sniffProfilePhotoMime(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffProfilePhotoMime(Buffer.from("MZ\x90\x00executable"))).toBeNull();
    expect(sniffProfilePhotoMime(Buffer.from("GIF89a"))).toBeNull();
  });
});

describe("sanitizeProfilePhoto", () => {
  it("re-encodes to JPEG, drops EXIF/GPS and turns the photo upright", async () => {
    // 600×400 stored sideways: EXIF orientation 6 = rotate 90° to view.
    const withExif = await sharp(await photo(600, 400))
      .withExif({
        IFD0: { Make: "PhoneCo", Artist: "Someone" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "10/1 39/1 0/1" },
      })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const before = await sharp(withExif).metadata();
    expect(before.exif).toBeDefined();
    expect(before.orientation).toBe(6);

    const result = await sanitizeProfilePhoto(withExif);
    const after = await sharp(result.data).metadata();
    expect(result.mimeType).toBe("image/jpeg");
    expect(after.format).toBe("jpeg");
    expect(after.exif).toBeUndefined();
    expect(after.xmp).toBeUndefined();
    expect(after.orientation).toBeUndefined();
    // Upright: the 600×400 sideways image becomes 400×600.
    expect([after.width, after.height]).toEqual([400, 600]);
    expect(result.data.includes(Buffer.from("PhoneCo"))).toBe(false);
  });

  it("caps the size at 1024 and never enlarges", async () => {
    const big = await sanitizeProfilePhoto(await photo(2400, 2400, "png"));
    expect([big.width, big.height]).toEqual([1024, 1024]);
    const small = await sanitizeProfilePhoto(await photo(300, 300, "webp"));
    expect([small.width, small.height]).toEqual([300, 300]);
  });

  it("rejects non-images, disguised files and corrupt images", async () => {
    await expect(sanitizeProfilePhoto(Buffer.from("<svg onload=alert(1)>"))).rejects.toBeInstanceOf(
      ProfilePhotoRejectedError,
    );
    // JPEG magic bytes followed by a script (polyglot / truncated).
    const polyglot = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.from("<?php system($_GET['c']); ?>".repeat(20)),
    ]);
    await expect(sanitizeProfilePhoto(polyglot)).rejects.toBeInstanceOf(ProfilePhotoRejectedError);
    // A real JPEG cut in half.
    const jpeg = await photo(500, 500);
    await expect(sanitizeProfilePhoto(jpeg.subarray(0, jpeg.length / 2))).rejects.toBeInstanceOf(
      ProfilePhotoRejectedError,
    );
  });

  it("refuses decompression bombs from the header, before decoding", async () => {
    await expect(sanitizeProfilePhoto(bombPng(30_000, 30_000))).rejects.toThrow(
      /too large|couldn't be read/,
    );
    await expect(sanitizeProfilePhoto(bombPng(11_000, 11_000))).rejects.toBeInstanceOf(
      ProfilePhotoRejectedError,
    );
  });

  it("refuses images that are too small to identify anyone", async () => {
    await expect(sanitizeProfilePhoto(await photo(50, 50))).rejects.toThrow(/too small/);
  });
});

describe("renderProfilePhotoVariant", () => {
  it("makes WebP copies at the requested size without metadata", async () => {
    const source = await sharp(await photo(1024, 1024))
      .withExif({ IFD0: { Make: "PhoneCo" } })
      .jpeg()
      .toBuffer();
    for (const size of [64, 128, 256, 512, 1024] as const) {
      const out = await renderProfilePhotoVariant(source, size);
      const meta = await sharp(out).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(size);
      expect(meta.exif).toBeUndefined();
    }
  });

  it("keeps proportions and never upscales an older 512 photo", async () => {
    const out = await renderProfilePhotoVariant(await photo(512, 384), 1024);
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([512, 384]);
  });
});
