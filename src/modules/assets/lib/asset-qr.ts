import QRCode from "qrcode";

/** SVG QR for printable asset labels (opaque lookup URL only). */
export async function renderAssetLookupQrSvg(
  lookupUrl: string,
): Promise<string> {
  return QRCode.toString(lookupUrl, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 1,
    width: 160,
    color: {
      dark: "#111111",
      light: "#ffffff",
    },
  });
}

export async function resolveRequestOrigin(
  headerList: Headers,
): Promise<string | null> {
  const host =
    headerList.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    headerList.get("host")?.trim() ||
    null;
  if (!host) return null;

  const proto =
    headerList.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");

  return `${proto}://${host}`;
}
