/**
 * Optional plain-background replacement for the photo cropper.
 *
 * Conventional image processing only (no AI, no model download, nothing
 * leaves the browser): the background colour is estimated from the photo's
 * outer edge, and only pixels that are close to that colour AND connected
 * to the edge are recoloured (a flood fill from the border). The person is
 * never re-drawn: skin, hair, face and clothing pixels are either left
 * exactly as they were or, along the outline, blended by a few percent so
 * the edge stays soft. Works best on a plain wall or studio backdrop; the
 * person always previews the result and can keep the original.
 */

export type Rgb = { r: number; g: number; b: number };

export function hexToRgb(hex: string): Rgb {
  const value = hex.replace("#", "");
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Median colour of the outermost pixel ring. */
export function estimateEdgeColour(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Rgb {
  const r: number[] = [];
  const g: number[] = [];
  const b: number[] = [];
  const push = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    r.push(data[i]);
    g.push(data[i + 1]);
    b.push(data[i + 2]);
  };
  for (let x = 0; x < width; x++) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    push(0, y);
    push(width - 1, y);
  }
  return { r: median(r), g: median(g), b: median(b) };
}

/**
 * Recolours the edge-connected background in place. `tolerance` is the
 * colour distance (0–255 scale) still counted as background; pixels within
 * the outer 30% of it are blended rather than replaced.
 * Returns the share of pixels changed (0–1).
 */
export function replacePlainBackground(
  image: { data: Uint8ClampedArray; width: number; height: number },
  target: Rgb,
  tolerance = 40,
): number {
  const { data, width, height } = image;
  const bg = estimateEdgeColour(data, width, height);
  const total = width * height;
  const limit = tolerance * tolerance;
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  let top = 0;

  const distance2 = (p: number) => {
    const i = p * 4;
    const dr = data[i] - bg.r;
    const dg = data[i + 1] - bg.g;
    const db = data[i + 2] - bg.b;
    return dr * dr + dg * dg + db * db;
  };
  const seed = (p: number) => {
    if (!visited[p] && distance2(p) <= limit) {
      visited[p] = 1;
      stack[top++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    seed(y * width);
    seed(y * width + width - 1);
  }

  let changed = 0;
  const soft = tolerance * 0.7;
  while (top > 0) {
    const p = stack[--top];
    const d = Math.sqrt(distance2(p));
    // 1 = full background, falling to 0 at the tolerance edge.
    const weight = d <= soft ? 1 : Math.max(0, (tolerance - d) / (tolerance - soft));
    const i = p * 4;
    data[i] = Math.round(data[i] + (target.r - data[i]) * weight);
    data[i + 1] = Math.round(data[i + 1] + (target.g - data[i + 1]) * weight);
    data[i + 2] = Math.round(data[i + 2] + (target.b - data[i + 2]) * weight);
    changed++;

    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) seed(p - 1);
    if (x < width - 1) seed(p + 1);
    if (y > 0) seed(p - width);
    if (y < height - 1) seed(p + width);
  }
  return changed / total;
}
