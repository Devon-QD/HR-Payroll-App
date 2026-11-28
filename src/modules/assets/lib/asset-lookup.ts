/**
 * Opaque asset tag / number lookup helpers for labels and scan landing.
 * QR payloads must not include HR/finance fields — only a lookup path/id.
 */

export function assetLookupCode(asset: {
  assetNumber: string;
  assetTag: string | null;
}): string {
  const tag = asset.assetTag?.trim();
  return tag && tag.length > 0 ? tag : asset.assetNumber;
}

/** Relative path encoded in labels/QR (opaque; no assignee/cost). */
export function buildAssetLookupPath(code: string): string {
  const trimmed = code.trim();
  const params = new URLSearchParams();
  params.set("q", trimmed);
  return `/assets/by-tag?${params.toString()}`;
}

export function buildAssetLookupUrl(
  code: string,
  origin: string | null | undefined,
): string {
  const path = buildAssetLookupPath(code);
  if (!origin) return path;
  const base = origin.replace(/\/$/, "");
  return `${base}${path}`;
}

export function normalizeAssetLookupQuery(
  value: string | null | undefined,
): string {
  return (value ?? "").trim();
}
