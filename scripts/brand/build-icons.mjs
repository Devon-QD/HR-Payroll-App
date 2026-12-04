// Builds the app icons from the original Inverted Edge logo file.
//   node scripts/brand/build-icons.mjs [path/to/logo.svg|png]
// Default source: public/brand/edgeconnect/inverted-edge-mark.svg.
// Writes (the logo is placed unchanged, centred, with even padding; never
// redrawn, recoloured or cropped):
//   app/icon.svg        copy of an SVG source (crisp at any size)
//   app/favicon.ico     16, 32 and 48 px (PNG-in-ICO)
//   app/apple-icon.png  180 px on white (iOS home screen)
//   public/brand/edgeconnect/inverted-edge-mark@{1,2,4}x.png  for raster-only places
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const src = path.resolve(process.argv[2] ?? path.join(root, "public/brand/edgeconnect/inverted-edge-mark.svg"));
const isSvg = src.toLowerCase().endsWith(".svg");
const input = readFileSync(src);

async function square(size, { background = { r: 0, g: 0, b: 0, alpha: 0 }, padding = 0.08 } = {}) {
  const inner = Math.round(size * (1 - padding * 2));
  const logo = await sharp(input, isSvg ? { density: 1200 } : {})
    .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: "lanczos3" })
    .png()
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: logo, gravity: "centre" }])
    .png()
    .toBuffer();
}

function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

if (isSvg) copyFileSync(src, path.join(root, "app/icon.svg"));

const sizes = [16, 32, 48];
const pngs = [];
for (const size of sizes) pngs.push({ size, data: await square(size, { padding: 0.04 }) });
writeFileSync(path.join(root, "app/favicon.ico"), ico(pngs));
writeFileSync(path.join(root, "app/apple-icon.png"), await square(180, { background: "#ffffff", padding: 0.14 }));

const meta = await sharp(input, isSvg ? { density: 1200 } : {}).metadata();
const ratio = (meta.width ?? 1) / (meta.height ?? 1);
for (const scale of [1, 2, 4]) {
  const h = 28 * scale;
  await sharp(input, isSvg ? { density: 1200 } : {})
    .resize(Math.round(h * ratio), h, { kernel: "lanczos3" })
    .png()
    .toFile(path.join(root, `public/brand/edgeconnect/inverted-edge-mark@${scale}x.png`));
}
console.log(`icons built from ${path.relative(root, src)}`);
