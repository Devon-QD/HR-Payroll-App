/**
 * Starting points for one country's public-sector terms: sources and draft
 * profiles, as DATA only. Nothing here is read by leave rules. HR adds one,
 * it becomes an ordinary draft, and it can't be activated until HR has
 * checked every source its numbers cite. A number is written here only when
 * the document itself was read, with the clause it came from; everything else
 * says that it needs HR review and has no number.
 */
import type { PolicySourceDetails, PolicySourceStatus } from "@/src/modules/hr/lib/policy-source";

export type TemplateSource = PolicySourceDetails & { key: string; status: Exclude<PolicySourceStatus, "VERIFIED"> };

const base = { referenceNumber: null, issuingAuthority: null, appliesTo: null, issuedOn: null, effectiveFrom: null, endsOn: null, link: null } as const;

export const TEMPLATE_SOURCES: readonly TemplateSource[] = [
  {
    ...base,
    key: "contract-2006",
    status: "NEEDS_REVIEW",
    kind: "CIRCULAR",
    title: "Revised Guidelines for Contract Employment",
    referenceNumber: "PD(bm): 12/2/1 Vol. IV",
    issuingAuthority: "Personnel Department",
    appliesTo: "Contract employees in the public service",
    issuedOn: "2006-05-18",
    link: "https://www.cpo.gov.tt/new/web/sites/default/files/2024-11/Circular%20-%20Revised%20Guidelines%20For%20Contract%20Employment.pdf",
    notes:
      "Read on 27 December 2026. HR to confirm that it applies to this organisation, and that nothing later changed it. The Personnel Department's procurement circular (positions from 1 May 2018) still relies on its vacation rules.\nIt also says: vacation not before the end of month 11; personal leave 5 days, first year only, out of vacation; compassionate leave 3 days; maternity leave 1 month on full and 2 months on half pay after 12 continuous months; a sick certificate after 2 days; each contract is a separate period, and an extension is part of the original.\nSee the 2013 circular for how unbroken service is counted, and for contracts under one year.",
  },
  {
    ...base,
    key: "civil-service-regulations",
    status: "NEEDS_REVIEW",
    kind: "REGULATION",
    title: "Civil Service Regulations, Chapter 23:01, regulations 72 to 88",
    issuingAuthority: "Government of Trinidad and Tobago",
    appliesTo: "Civil servants",
    link: "http://www.scd.org.tt/images/regulations/Civil%20Service%20Regulations.pdf",
    notes: "Read in the revised edition of 2006, except the table of days in regulation 72. HR to confirm the days from that table and any later amendment.",
  },
  {
    ...base,
    key: "maternity-act",
    status: "NEEDS_REVIEW",
    kind: "ACT",
    title: "Maternity Protection Act, Chapter 45:57",
    issuingAuthority: "Parliament of Trinidad and Tobago",
    effectiveFrom: "1998-04-15",
    link: "https://laws.gov.tt/ttdll-web2/revision/download/79174?type=act",
    notes:
      "Read on 27 December 2026 in the unofficial version updated to 31 December 2014 (Act 4 of 1998, amended by Act 7 of 2012). HR to confirm that nothing later amended it.\nSection 9: 14 weeks, from up to 6 weeks before the due date. The employer pays one month at full pay and two months at half pay. If that plus the NIS maternity benefit is less than full pay, the employer pays the difference.\nSection 8: 12 months' continuous employment by the due date (daily rated: 150 working days in 12 months), written notice 8 weeks before, a medical certificate, and written intention to return.\nSection 10: up to 12 more weeks for medical reasons (6 at half pay, 6 without pay), or up to 4 weeks without pay for other reasons.\nSection 18: paid once in 24 months; the leave itself has no limit.\nSection 19: on top of vacation and sick leave.\nSection 7: paid time off for prenatal appointments.\nSection 5: better terms in another law, an industrial award or a collective agreement apply instead.",
  },
  {
    ...base,
    key: "maternity-bill-2026",
    status: "NOT_IN_FORCE",
    kind: "OTHER",
    title: "Maternity Protection (Amendment) Bill, 2026",
    issuingAuthority: "Parliament of Trinidad and Tobago",
    link: "https://www.ttparliament.org/publication/the-maternity-protection-amendment-bill-2026/",
    notes: "A Bill. Nothing found on 27 December 2026 shows it is law. Don't set up leave from it until HR confirms it was passed and when it starts.",
  },
  {
    ...base,
    key: "admin-framework-2013",
    status: "NEEDS_REVIEW",
    kind: "CIRCULAR",
    title: "Administrative Framework circular, 18 January 2013",
    issuingAuthority: "Personnel Department",
    issuedOn: "2013-01-18",
    link: "https://www.cpo.gov.tt/new/web/sites/default/files/2024-11/Circular%20-%20Administrative%20Framework%2001-18-2013.pdf",
    notes:
      "Read on 27 December 2026, as far as it is published. The file stops at the title page of Appendix 3, so the sample contracts and their leave schedules were not read. HR to ask the Personnel Department for Appendix 3.\nIt changes no number of vacation days.\nParagraph 14: a contract of less than one year has no leave or gratuity.\nParagraph 15: vacation follows salary and unbroken service. A break between contracts ends the service, unless the break is only weekends or public holidays.\nIt covers clerical, secretarial, manipulative, human resource, communications and legal positions. Other contract positions stay on the 2006 guidelines.\nHR to confirm that it applies to this organisation.",
  },
];

export type TemplateAmount = {
  category: "VACATION" | "SICK";
  daysPerYear: number;
  minimumServiceMonths?: number;
  maximumServiceMonths?: number;
  minimumSalary?: number;
  maximumSalary?: number;
  sourceKey: string;
  clause: string;
};

export type ProfileTemplate = { key: string; name: string; summary: string; description: string; sourceKeys: string[]; amounts: TemplateAmount[] };

const VACATION = "Vacation leave";
const contract = (row: Omit<TemplateAmount, "sourceKey">): TemplateAmount => ({ ...row, sourceKey: "contract-2006" });
const empty = (key: string, name: string, basis: string, sourceKeys: string[] = []): ProfileTemplate => ({
  key,
  name,
  summary: `No numbers: needs HR review. Fill in from ${basis}.`,
  description: `Template. Needs HR review: fill in the days from ${basis}, and name the source on each.`,
  sourceKeys,
  amounts: [],
});

export const PROFILE_TEMPLATES: readonly ProfileTemplate[] = [
  {
    key: "contract",
    name: "Contract employees",
    summary: "Vacation and sick days from the 2006 contract guidelines, each citing them. HR checks the circular before use.",
    description: "Template from the Revised Guidelines for Contract Employment, 2006. Needs HR review before use.",
    sourceKeys: ["contract-2006", "admin-framework-2013"],
    // "From the seventh consecutive year" is after 72 completed months.
    amounts: [
      contract({ category: "VACATION", daysPerYear: 15, maximumServiceMonths: 71, maximumSalary: 5000, clause: `${VACATION}: up to $5,000 a month` }),
      contract({ category: "VACATION", daysPerYear: 20, maximumServiceMonths: 71, minimumSalary: 5000.01, clause: `${VACATION}: above $5,000 a month` }),
      contract({ category: "VACATION", daysPerYear: 20, minimumServiceMonths: 72, maximumSalary: 5000, clause: `${VACATION}: 5 more days from the seventh consecutive year` }),
      contract({ category: "VACATION", daysPerYear: 25, minimumServiceMonths: 72, minimumSalary: 5000.01, clause: `${VACATION}: 5 more days from the seventh consecutive year` }),
      contract({ category: "SICK", daysPerYear: 14, clause: "Sick leave" }),
    ],
  },
  empty("civil-service", "Permanent public officers", "the Civil Service Regulations", ["civil-service-regulations"]),
  empty("temporary", "Temporary public officers", "the regulations and circulars that apply to temporary officers"),
  empty("daily-rated", "Daily-rated employees", "their collective agreement"),
  empty("teaching", "Teaching service", "the Teaching Service regulations and agreement"),
  empty("protective", "Protective services", "the service's own Act and regulations"),
  empty("health", "Regional health authority staff", "the authority's terms and agreements"),
  empty("tha", "Tobago House of Assembly staff", "the Assembly's own terms"),
  empty("statutory", "Statutory authority or state enterprise staff", "the body's own staff rules and agreements"),
];
