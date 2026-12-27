import type { SettingsGroup, SettingsItem } from "@/src/config/settings-nav.config";

/**
 * What is on each settings page, in the words people look for. Searching for
 * "severance" or "carry over" finds the page even though neither word is in
 * its name. Used by the box on Settings and by Ctrl+K. Client-safe.
 */
export const SETTING_WORDS: Readonly<Record<string, string>> = {
  "/administration/organization": "company name, address, time zone, currency, date format, contact",
  "/administration/appearance": "logo, colours, theme, dark, motion, animations, background picture, celebrations, thanks, birthday",
  "/people/structure": "organisation chart, reporting line, manager, job title, vacancy",
  "/settings/employment": "probation, contract number, employment type, employee fields, document expiry reminders, employee file",
  "/people/documents/templates": "job letter, reference letter, contract wording",
  "/people/lifecycle/templates": "onboarding, offboarding, exit, checklist, new starter, leaver",
  "/appraisals/templates": "performance review, rating, score, questions",
  "/people/leave/studio": "leave policy, policies, entitlements, policy history, versions, payroll treatment, leave catalogue",
  "/people/leave/types": "carry over, entitlement, days a year, half day, negative balance, paid leave, unpaid leave, pay while on leave, pay out unused leave, medical certificate",
  "/people/leave/rules": "carry over, use it or lose it, forfeiture, expiry of leave, notice, short notice, first months, personal leave, weekend between leave days, vacation wait",
  "/people/leave/year": "contract year, calendar year, anniversary, leave reset, part years",
  "/people/leave/holidays": "public holiday, bank holiday, carnival, day off",
  "/people/leave/visibility": "who's out, calendar, privacy, roles that see everyone",
  "/people/leave/cover": "minimum staff, too many away, clash",
  "/people/leave/duty": "resumption of duty, assumption of duty, return to work form",
  "/people/leave/profiles": "employment terms and conditions, public officers, daily rated, leave names, who gets which leave",
  "/people/leave/simulator": "simulator, test a policy, what if, trial, preview leave",
  "/people/leave/sources": "act, law, regulation, circular, cabinet minute, collective agreement, legal reference, authority",
  "/people/leave/sick-policies": "extended sick leave, NIS sickness benefit, medical board",
  "/people/leave/sick-pay-classes": "extended sick pay, half pay",
  "/people/leave/absence-patterns": "bradford score, frequent sickness",
  "/settings/approvals": "who approves, sign-off, second person, pay run approval, expense approval, contract approval, requisition approval, appraisal approval",
  "/people/leave/workflow": "leave approval, use or lose alert",
  "/people/leave/workflow/routing": "reminder, escalate, overdue approval, late approval",
  "/people/leave/workflow/profiles": "different approver, special route, chain",
  "/governance/studio": "change the steps, add an approver, leave approval steps, publish a route",
  "/governance/relationships": "reporting officer, supervisor, exception for one person",
  "/governance/authority": "delegation, acting, cover for an approver, limit, sign on behalf",
  "/governance/settings": "approver away, on leave, same person twice, vacant post, workflow notices, reminders, deadline warning, emails",
  "/payroll/settings/nis": "national insurance, contribution, earnings class",
  "/payroll/settings/nis/class-z": "national insurance, over 65, under 16, pensioner, injury",
  "/payroll/settings/paye": "income tax, personal allowance, tax rate, 25%",
  "/payroll/settings/health": "health surcharge rate, weekly rate",
  "/payroll/settings/minimum-wage": "lowest pay, hourly rate",
  "/payroll/settings/overtime": "time and a half, double time, week start day",
  "/payroll/settings/pay-rules":
    "severance, retrenchment, redundancy, back pay, unpaid leave, bonus tax, deduction limit, take-home, travelling allowance limit, filing day, TD4 due date, gratuity reminders, hours a week, part of a month, tax refund",
  "/payroll/settings/deductions-by-group": "union dues, pension plan, medical plan, group deduction",
  "/payroll/settings/what-if": "try a rate, test a change",
  "/administration/allowances": "travelling, housing, meal, phone, uniform, taxable allowance",
  "/payroll/settings/components": "loan, garnishment, pension, savings, advance, recurring pay item",
  "/payroll/settings/expense-categories": "claim, receipt, limit, reimbursement, mileage",
  "/payroll/settings/gratuity": "end of contract, lump sum, gratuity rate, gratuity tax",
  "/payroll/settings/filing": "BIR number, NIS employer number, PAYE number",
  "/payroll/settings/td4": "TD4 boxes, year end certificate",
  "/payroll/settings/accounting": "quickbooks, xero, journal, accounts, general ledger",
  "/payroll/settings/payslip-appearance": "watermark, small print, payslip logo, print",
  "/payroll/settings/ach/banks": "bank list, routing number, branch, transit",
  "/payroll/settings/ach": "direct deposit, bank transfer, salary file, company account",
  "/payroll/settings/export-profiles": "bank file, csv, column order",
  "/administration/numbering-sequences": "employee number, contract number, prefix, next number",
  "/settings/registry": "letters register, file number, reference, import register",
  "/settings/registry/lists": "minister, permanent secretary, authority, category",
  "/assets/setup": "asset category, asset details, brand, colour",
  "/assets/inventory/settings": "stock, unit, supplier, store, reorder level, minimum stock",
  "/administration/notifications/email": "sent email, failed email, not received",
  "/administration/notifications/email/setup": "smtp, sender address, mail password",
  "/administration/notifications/email/digest": "morning summary, daily email",
  "/administration/notifications/phone": "push, phone alert, mobile, notify, buzz",
  "/administration/messages": "chat, staff messages, delete messages, keep messages",
  "/settings/help-desk": "response time, target, close request, confidential",
  "/administration/access": "password reset, new user, permission, role, lock account, sign-in",
  "/administration/access/review": "who has access, old accounts, unused logins",
  "/settings/security": "two-step, authenticator, code, delete records, keep payroll records",
  "/administration/audit": "history, who changed, log",
  "/settings/backups": "restore, usb, nas, copy, passphrase",
  "/administration/health": "virus scanner, disk space, storage, down",
  "/settings/updates": "new version, install, upgrade",
};

export type SettingHit = {
  href: string;
  label: string;
  /** Where it lives: the group, and the page it is a tab of. */
  where: string;
  /** Why it matched, when its name does not say so. */
  because: string | null;
  icon: SettingsItem["icon"];
};

const plain = (text: string) =>
  text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9%]+/g, " ").trim();

/** Every typed word starts a word of the text: "carry ov" finds "carry over". */
function holds(text: string, words: readonly string[]): boolean {
  const at = ` ${plain(text)}`;
  return words.every((word) => at.includes(` ${word}`));
}

/**
 * Pages that fit what was typed: names first, then what is on the page, then
 * its description. Only searches the groups given, already filtered for the
 * viewer. An empty search gives nothing.
 */
export function searchSettings(groups: readonly SettingsGroup[], query: string, limit = 12): SettingHit[] {
  const words = plain(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const hits: (SettingHit & { rank: number })[] = [];
  for (const group of groups) {
    for (const item of group.items) {
      const pages = item.tabs?.length ? item.tabs : [{ label: item.label, href: item.href }];
      for (const page of pages) {
        const first = page.href === item.href;
        const phrases = (SETTING_WORDS[page.href] ?? "").split(", ").filter(Boolean);
        const phrase = phrases.find((text) => holds(text, words));
        const rank = holds(page.label, words) || (first && holds(item.label, words))
          ? 0
          : phrase
            ? 1
            : holds(`${page.label} ${item.label} ${phrases.join(" ")}`, words)
              ? 2
              : first && holds(`${item.label} ${item.description} ${group.label}`, words)
                ? 3
                : null;
        if (rank === null) continue;
        hits.push({
          href: page.href,
          label: page.label === item.label || !first ? page.label : item.label,
          where: item.tabs && !first ? `${group.label} · ${item.label}` : group.label,
          because: rank === 1 && phrase ? phrase : null,
          icon: item.icon,
          rank,
        });
      }
    }
  }
  return hits
    .map((hit, order) => ({ hit, order }))
    .sort((a, b) => a.hit.rank - b.hit.rank || a.order - b.order)
    .slice(0, limit)
    .map(({ hit }) => ({ href: hit.href, label: hit.label, where: hit.where, because: hit.because, icon: hit.icon }));
}
