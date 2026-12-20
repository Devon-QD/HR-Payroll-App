/**
 * Addresses that answer with a file, not a page (route handlers in app/).
 *
 * A page link must never point at one: Next.js requests links in the
 * background as soon as they are on screen, so a download would run, and be
 * logged, without anyone clicking it. `src/components/app/link.tsx` uses this
 * to render a plain link instead. `download-path.test.ts` checks the rule
 * against every route handler and page in app/.
 */
const DOWNLOAD_PATHS: readonly RegExp[] = [
  /\/(export|ach-export|bank-export|bank-export-xlsx|gl-export|fcb-worksheet|etax|merge)$/,
  /^\/payroll\/runs\/[^/]+\/pdf$/,
  /^\/payroll\/runs\/[^/]+\/payslips\/(zip|[^/]+\/pdf)$/,
  /^\/payroll\/runs\/[^/]+\/payments\/[^/]+\/download$/,
  /^\/payroll\/payment-instructions\/import\/template$/,
  /^\/payroll\/hours\/template$/,
  /^\/people\/employees\/import\/template$/,
  /^\/payroll\/employees\/[^/]+\/prior-employment\/[^/]+\/documents\/[^/]+$/,
  /^\/payroll\/settings\/payslip-appearance\/watermark$/,
  /^\/people\/employees\/[^/]+\/photo$/,
  /^\/people\/employees\/[^/]+\/contracts\/[^/]+\/document$/,
  /^\/people\/employees\/[^/]+\/employment-records\/[^/]+\/files\/[^/]+$/,
  /^\/people\/structure\/positions\/[^/]+\/job-description\/[^/]+$/,
  /^\/cases\/[^/]+\/files\/[^/]+$/,
  /^\/assets\/inventory\/(items|movements)\/[^/]+\/files\/[^/]+$/,
  /^\/change-requests\/[^/]+\/document$/,
  /^\/expenses\/[^/]+\/receipt$/,
  /^\/people\/leave\/sick-cases\/[^/]+\/documents\/[^/]+$/,
  /^\/settings\/backups\/(download\/[^/]+|restore\/upload)$/,
  /^\/(brand-logo|login-backdrop)$/,
  /\/(file|attachment)$/,
  /\/attachments\/[^/]+$/,
  /\/versions\/[^/]+$/,
];

export function isDownloadPath(href: string): boolean {
  if (!href.startsWith("/")) return false;
  const path = href.split(/[?#]/, 1)[0]!.replace(/\/+$/, "");
  return DOWNLOAD_PATHS.some((pattern) => pattern.test(path));
}
