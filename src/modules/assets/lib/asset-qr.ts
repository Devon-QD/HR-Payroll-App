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

  const forwarded =
    headerList.get("x-forwarded-proto")?.split(",")[0]?.trim() || null;
  if (forwarded) {
    return `${forwarded}://${host}`;
  }

  const base = process.env.APP_BASE_URL?.trim();
  if (base?.startsWith("http://") || base?.startsWith("https://")) {
    try {
      return `${new URL(base).protocol}//${host}`;
    } catch {
      // fall through
    }
  }

  const hostname = host.split(":")[0] ?? host;
  const isLocalOrPrivate =
    hostname === "localhost" ||
    hostname.startsWith("127.") ||
    hostname.startsWith("10.") ||
    hostname.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);

  const proto = isLocalOrPrivate ? "http" : "https";
  return `${proto}://${host}`;
}
