export function employeeFileInlineHref(href: string): string {
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.set("inline", "1");
  return `${path}?${params.toString()}`;
}

export function employeeFilePreviewKind(
  mimeType: string | null | undefined,
): "image" | "pdf" | "unknown" | "unsupported" {
  if (!mimeType) {
    return "unknown";
  }
  if (mimeType.startsWith("image/")) {
    return "image";
  }
  if (mimeType === "application/pdf") {
    return "pdf";
  }
  return "unsupported";
}
