/**
 * Short how-to guides (account menu → Guides). Each section is shown to the
 * people it applies to: `anyOf` permissions, or everyone with an employee
 * record. Plain text; keep each step to one sentence.
 */

export type GuideStep = string;

export type GuideTopic = {
  id: string;
  title: string;
  steps: GuideStep[];
  /** Where to go to do it. */
  link?: { label: string; href: string };
};

export type GuideSection = {
  id: string;
  title: string;
  /** Shown when the viewer holds any of these; omitted = everyone with an employee record. */
  anyOf?: readonly string[];
  topics: GuideTopic[];
};

export const GUIDE_SECTIONS: readonly GuideSection[] = [
  {
    id: "everyone",
    title: "For everyone",
    topics: [
      {
        id: "update-details",
        title: "Update your details",
        steps: [
          "Open My Profile and find Update your details.",
          "Edit contact details saves your phone and emergency contact straight away.",
          "Change personal details (name, date of birth, address, sign-in email, ID numbers) goes to HR; your record changes when they approve.",
          "Your requests are listed underneath; withdraw one while it's waiting if you change your mind.",
        ],
        link: { label: "My Profile", href: "/me#update-details" },
      },
      {
        id: "bank-change",
        title: "Change the account you're paid into",
        steps: [
          "On My Profile, choose Change bank account and enter the new account twice.",
          "Payroll can approve it 3 working days later; you keep being paid to your current account until then.",
          "You get a notice as soon as it's requested. If you didn't ask for it, withdraw it and tell HR straight away.",
        ],
        link: { label: "My Profile", href: "/me#update-details" },
      },
      {
        id: "notes-with-hr",
        title: "Notes with HR",
        steps: [
          "My Profile → Notes with HR is a private thread between you and HR about your record.",
          "You can reply and attach a file (PDF, Word or image); files are checked for viruses first.",
        ],
        link: { label: "My Profile", href: "/me#comments" },
      },
      {
        id: "download-data",
        title: "Download your data",
        steps: [
          "My Profile → Download my data saves a file with your record, leave, payslip totals, assets and requests.",
          "Bank account numbers show only their last four digits.",
        ],
      },
    ],
  },
  {
    id: "managers",
    title: "For managers",
    anyOf: ["leave.approve"],
    topics: [
      {
        id: "team",
        title: "Your team",
        steps: [
          "My Profile → Team lists your direct reports, their open items and their emergency contacts.",
          "Leave waiting for you shows in To do; when you're away, it moves to your alternate or the next person up.",
        ],
        link: { label: "Team", href: "/me/team" },
      },
    ],
  },
  {
    id: "hr",
    title: "For HR",
    anyOf: ["people.manage", "people.intake.submit"],
    topics: [
      {
        id: "new-people",
        title: "Adding a new person needs a second HR person",
        steps: [
          "Add person asks first how you are adding them: new, already works here, or coming back. Many people who already work here can come from a file.",
          "It saves as you type and is then sent for review instead of creating the record.",
          "Someone else in HR approves it under People → New people to review, which creates the record, or returns it with a note.",
          "Approving a new or returning person starts their onboarding, unless the entry says not to. Nothing is sent to people who already work here.",
          "A returned entry reopens with what you typed (Fix and resubmit); you can't approve your own.",
        ],
        link: { label: "New people to review", href: "/people/drafts" },
      },
      {
        id: "policies",
        title: "Policies: what people are asked to do",
        steps: [
          "When you publish a policy you choose what it asks: only read it, confirm, acknowledge, sign, answer questions, or have a manager or HR check. Information only asks nothing.",
          "If something is not clear, people ask a question instead of agreeing. It comes to the person you named for the policy, or to HR, in To do.",
          "Send to people asks a chosen group for one or more policies, for example once a year. You see how many will be asked before it goes out.",
          "A new version can ask everyone again. What people did before is kept with the exact version.",
        ],
        link: { label: "Policies", href: "/announcements?view=policies" },
      },
      {
        id: "change-requests",
        title: "Employees' change requests",
        steps: [
          "People → Change requests lists name, date of birth, address, sign-in email and ID changes employees asked for.",
          "Approve to update the record, or reject with a reason the employee will see.",
        ],
        link: { label: "Change requests", href: "/people/change-requests" },
      },
      {
        id: "notes",
        title: "Notes on a record",
        steps: [
          "At the bottom of an employee's record, add a note: HR only, or shared with the employee.",
          "Choose people to notify; the notice never includes the note's text.",
        ],
      },
      {
        id: "hire-exit",
        title: "Hire and exit tasks",
        steps: [
          "Tasks assigned to you show in To do, earliest due first.",
          "HR also sees how many open tasks have nobody assigned; give each an owner on the person's Joining and leaving tab.",
        ],
        link: { label: "People lifecycle", href: "/people/lifecycle" },
      },
    ],
  },
  {
    id: "payroll",
    title: "For payroll",
    anyOf: ["payroll.bank_accounts.update", "payroll.manage", "payroll.view"],
    topics: [
      {
        id: "bank-changes",
        title: "Bank changes",
        steps: [
          "Payroll → Bank changes lists accounts employees asked to change, and accounts payroll entered, imported or removed.",
          "A change an employee asked for can be approved 3 working days later. A change payroll entered can be approved straight away, but not by the person who entered it.",
          "If two-step verification is on, approving needs your authenticator code.",
          "Reject with a reason if it looks wrong, and check with the employee directly.",
        ],
        link: { label: "Bank changes", href: "/payroll/bank-changes" },
      },
      {
        id: "statutory-flags",
        title: "Statutory changes in pay run review",
        steps: [
          "A draft pay run's 'what changed' summary lists PAYE, NIS or Health Surcharge that started, stopped or jumped since the last posted pay.",
          "Check each before approving the run.",
        ],
      },
    ],
  },
  {
    id: "assets",
    title: "For the assets team",
    anyOf: ["assets.manage", "assets.intake.submit"],
    topics: [
      {
        id: "new-assets",
        title: "Adding assets needs a second person",
        steps: [
          "New asset and Bulk receive send the entry for review.",
          "Someone else on the assets team approves it under Assets → New assets to review, which adds it to the register.",
        ],
        link: { label: "New assets to review", href: "/assets/drafts" },
      },
      {
        id: "assets-page",
        title: "The Assets page",
        steps: [
          "Click an asset to see it beside the list: holder, dates, last count and recent activity.",
          "The tiles show the change since the start of the month.",
        ],
        link: { label: "Assets", href: "/assets" },
      },
    ],
  },
  {
    id: "admins",
    title: "For administrators",
    anyOf: ["administration.view"],
    topics: [
      {
        id: "access-review",
        title: "Access review, every 90 days",
        steps: [
          "Settings → Access review lists every account; flagged ones (no two-step verification on privileged access, no recent sign-in, leavers, expired roles) come first.",
          "Fix or note each flagged account, then Record this review.",
        ],
        link: { label: "Access review", href: "/administration/access/review" },
      },
      {
        id: "system-health",
        title: "System health",
        steps: [
          "The app checks the virus scanner, storage and its background jobs every 15 minutes, and notices when it was down.",
          "You get a notice when something breaks and when it's fixed; Settings → System health shows the history.",
        ],
        link: { label: "System health", href: "/administration/health" },
      },
    ],
  },
];

export function guideSectionsFor(viewer: { hasEmployee: boolean; canAny: (...codes: string[]) => boolean }): GuideSection[] {
  return GUIDE_SECTIONS.filter((section) =>
    section.anyOf ? viewer.canAny(...section.anyOf) : viewer.hasEmployee,
  );
}

/**
 * Header Help link target for a page (PageHeader, RecordBand): the closest
 * guide section or "Words we use" entry, else the Guides page. First match
 * wins, so keep longer paths above their parents.
 */
const HELP_ANCHORS: readonly (readonly [prefix: string, anchor: string])[] = [
  ["/me/td4", "td4"],
  ["/me/payslip", "words-we-use"],
  ["/me/gratuity", "gratuity"],
  ["/me/team", "team"],
  ["/me/probation-reviews", "probation"],
  ["/me/duty", "assumption-of-duty"],
  ["/me", "everyone"],
  ["/people/drafts", "new-people"],
  ["/people/change-requests", "change-requests"],
  ["/people/lifecycle", "hire-exit"],
  ["/people/leave/absence-patterns", "bradford-factor"],
  ["/people/leave/duty", "resumption-of-duty"],
  ["/people", "hr"],
  ["/announcements", "policies"],
  ["/payroll/bank-changes", "bank-changes"],
  ["/payroll/gratuity", "gratuity"],
  ["/payroll/runs", "pay-run"],
  ["/payroll", "payroll"],
  ["/reports/payroll/td4", "td4"],
  ["/reports/payroll/nis-return", "nis"],
  ["/reports/payroll/nis-detail", "nis"],
  ["/reports/people/leave-register", "bradford-factor"],
  ["/assets/drafts", "new-assets"],
  ["/assets/inventory/stocktakes", "stocktake"],
  ["/assets", "assets"],
  ["/registry", "registry-reference"],
  ["/administration/access/review", "access-review"],
  ["/administration/health", "system-health"],
  ["/administration", "admins"],
  ["/settings", "admins"],
];

export function helpHrefForPath(pathname: string | null | undefined): string {
  if (pathname) {
    for (const [prefix, anchor] of HELP_ANCHORS) {
      if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return `/guides#${anchor}`;
    }
  }
  return "/guides";
}
