/**
 * Plain-English meanings for the words and short forms the app uses.
 *
 * One source for both the <Term> pop-up (src/components/ui/term.tsx) and the
 * "Words we use" section in Guides (/guides#<anchor>). Keep each meaning to
 * one or two short sentences a non-specialist can follow. Trinidad & Tobago
 * context; where a statutory detail can change, keep the wording general.
 */

export type GlossaryEntry = {
  /** Short form or word as people see it on screen. */
  term: string;
  /** Full name, when the term is a short form. */
  fullName?: string;
  /** One or two plain sentences. */
  meaning: string;
  /** Anchor on /guides (lower-case, no spaces). */
  anchor: string;
};

export const GLOSSARY = {
  PAYE: {
    term: "PAYE",
    fullName: "Pay As You Earn",
    meaning:
      "Income tax taken from each pay by the employer and sent to the Board of Inland Revenue (BIR). How much depends on your pay and your allowances.",
    anchor: "paye",
  },
  NIS: {
    term: "NIS",
    fullName: "National Insurance",
    meaning:
      "A weekly contribution taken from pay, with a larger share added by the employer, and paid to the National Insurance Board. It pays for benefits such as sick pay, maternity pay and your pension.",
    anchor: "nis",
  },
  NIB: {
    term: "NIB",
    fullName: "National Insurance Board",
    meaning:
      "The government body that collects NIS contributions and pays National Insurance benefits.",
    anchor: "nib",
  },
  HS: {
    term: "Health Surcharge",
    meaning:
      "Health Surcharge (HS) is a small weekly amount taken from pay towards public health care. It is paid to the BIR along with PAYE.",
    anchor: "health-surcharge",
  },
  BIR: {
    term: "BIR",
    fullName: "Board of Inland Revenue",
    meaning:
      "The government office that collects income tax (PAYE) and Health Surcharge, and receives the yearly TD4 returns.",
    anchor: "bir",
  },
  TD1: {
    term: "TD1",
    fullName: "Employee's declaration",
    meaning:
      "The form an employee fills in so the employer knows which tax allowances to use. Without a TD1 the personal allowance is not given, so more PAYE is taken.",
    anchor: "td1",
  },
  TD4: {
    term: "TD4",
    fullName: "Certificate of Emoluments",
    meaning:
      "The yearly statement from the employer showing what you were paid and how much tax was taken in that year. You use it for your own tax return.",
    anchor: "td4",
  },
  ACH: {
    term: "ACH",
    fullName: "Automated Clearing House",
    meaning:
      "The bank file used to pay salaries straight into each person's bank account in one go.",
    anchor: "ach",
  },
  YTD: {
    term: "YTD",
    fullName: "Year to date",
    meaning:
      "The running total from the start of the year (1 January) up to and including this pay.",
    anchor: "ytd",
  },
  GRATUITY: {
    term: "Gratuity",
    meaning:
      "A lump sum paid at the end of a contract, usually a share of the basic pay earned over the contract, as the contract or policy sets out.",
    anchor: "gratuity",
  },
  BRADFORD: {
    term: "Bradford factor",
    meaning:
      "A score that shows how often someone is away for short spells. Many short absences give a higher score than one long absence of the same total days.",
    anchor: "bradford-factor",
  },
  CLASS_Z: {
    term: "Class Z",
    fullName: "NIS Class Z",
    meaning:
      "The NIS category for people of retirement age who draw an NIS retirement benefit but still work. Only the employer pays, a smaller weekly amount that covers injury at work.",
    anchor: "class-z",
  },
  PAY_RUN: {
    term: "Pay run",
    meaning:
      "One round of paying people for a pay period, for example the month of March: the pay is worked out, checked, approved and then paid.",
    anchor: "pay-run",
  },
  PAY_PERIOD: {
    term: "Pay period",
    meaning:
      "The stretch of time a pay covers, such as one month or one fortnight.",
    anchor: "pay-period",
  },
  POSTED: {
    term: "Posted",
    meaning:
      "A pay run that has been approved and finalised. Its payslips are fixed and count towards year-to-date totals.",
    anchor: "posted",
  },
  RECONCILED: {
    term: "Reconciled",
    meaning:
      "Checked against another record, such as the bank statement or a count, and found to match (or the differences explained).",
    anchor: "reconciled",
  },
  BACK_PAY: {
    term: "Back pay",
    meaning:
      "Money owed for an earlier period that was not paid at the time, for example after a late pay rise. It is added to a later pay.",
    anchor: "back-pay",
  },
  PROBATION: {
    term: "Probation",
    meaning:
      "A trial period at the start of a job. At the end, the manager confirms the person in the role, extends the trial, or ends the employment.",
    anchor: "probation",
  },
  ASSUMPTION_OF_DUTY: {
    term: "Assumption of duty",
    meaning:
      "The form that records the day a person actually starts in a post, such as a new job or a new contract.",
    anchor: "assumption-of-duty",
  },
  RESUMPTION_OF_DUTY: {
    term: "Resumption of duty",
    meaning:
      "The form that records the day a person returns to work after leave.",
    anchor: "resumption-of-duty",
  },
  ACTING: {
    term: "Acting appointment",
    meaning:
      "When someone temporarily does a higher or different job, for example while the post holder is away. It may come with extra pay.",
    anchor: "acting-appointment",
  },
  SECONDMENT: {
    term: "Secondment",
    meaning:
      "When an employee works for another department or organisation for a set time, then returns to their own job.",
    anchor: "secondment",
  },
  REGISTRY_REFERENCE: {
    term: "Registry reference",
    meaning:
      "The file number given to a letter or document in the registry, so it can be found again later.",
    anchor: "registry-reference",
  },
  STOCKTAKE: {
    term: "Stocktake",
    meaning:
      "Counting what is actually on the shelves and comparing it with what the records say should be there.",
    anchor: "stocktake",
  },
  CUSTODIAN: {
    term: "Custodian",
    meaning:
      "The person responsible for looking after an asset, such as a laptop or vehicle, and for reporting if it is lost or damaged.",
    anchor: "custodian",
  },
} as const satisfies Record<string, GlossaryEntry>;

export type GlossaryCode = keyof typeof GLOSSARY;

/** All entries A–Z by the word shown on screen (Guides → Words we use). */
export function glossaryAlphabetical(): GlossaryEntry[] {
  return (Object.values(GLOSSARY) as GlossaryEntry[]).sort((a, b) =>
    a.term.localeCompare(b.term, "en", { sensitivity: "base" }),
  );
}

/** Link to the entry in Guides → Words we use. */
export function glossaryHref(code: GlossaryCode): string {
  return `/guides#${GLOSSARY[code].anchor}`;
}
