import { appConfig } from "@/src/config/app.config";
import { productAttribution, productBrand, productCopyrightYear } from "@/src/config/brand";

export type EmailTemplateVariables = Record<
  string,
  string | number | boolean | null | undefined
>;

function escapedHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function renderTemplate(
  template: string,
  variables: EmailTemplateVariables,
  escapeValues = false,
): string {
  return template.replace(
    /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g,
    (_match, key: string) => {
      const value = variables[key];

      return escapeValues ? escapedHtml(value) : String(value ?? "");
    },
  );
}

export function wrapSystemEmailHtml(options: {
  heading: string;
  bodyHtml: string;
  brandName: string;
  actionLabel?: string | null;
  actionUrl?: string | null;
}): string {
  const brandName = options.brandName.trim() || appConfig.displayName;
  const action =
    options.actionLabel && options.actionUrl
      ? `
 <p style="margin:24px 0">
 <a
 href="${escapedHtml(options.actionUrl)}"
 style="
 display:inline-block;
 padding:11px 18px;
 border:1px solid ${productBrand.violet};
 border-radius:6px;
 background:${productBrand.violet};
 color:#ffffff;
 text-decoration:none;
 font-weight:600;"
 >
 ${escapedHtml(options.actionLabel)}
 </a>
 </p>
 `
      : "";

  return `
<!doctype html>
<html lang="en">
 <body style="margin:0;background:#f5f5f5;font-family:Arial,sans-serif;color:#111827">
 <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
 <tr>
 <td align="center" style="padding:32px 16px">
 <table
 width="100%"
 cellpadding="0"
 cellspacing="0"
 role="presentation"
 style="max-width:640px;background:#ffffff;border:1px solid #d1d5db;border-top:3px solid ${productBrand.violet}"
 >
 <tr>
 <td style="padding:22px 28px;border-bottom:1px solid #e5e7eb">
 <strong style="font-size:18px">${escapedHtml(brandName)}</strong>
 </td>
 </tr>

 <tr>
 <td style="padding:28px">
 <h1 style="margin:0 0 18px;font-size:22px">
 ${escapedHtml(options.heading)}
 </h1>

 <div style="font-size:15px;line-height:1.65">
 ${options.bodyHtml}
 </div>

 ${action}
 </td>
 </tr>

 <tr>
 <td style="padding:18px 28px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
 This is an automated message from ${escapedHtml(brandName)}.
 <br />
 <span style="color:#9ca3af">
 Sent with <strong style="color:#4b5563;font-weight:600">${productBrand.name}</strong>
 · <a href="${productBrand.companyUrl}" style="color:#6b7280;text-decoration:underline">${productAttribution}</a>
 · ${productCopyrightYear()}
 </span>
 </td>
 </tr>
 </table>
 </td>
 </tr>
 </table>
 </body>
</html>
 `.trim();
}
