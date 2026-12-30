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
  /** Only for people who hold any of these, within a section they already see. */
  anyOf?: readonly string[];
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
        id: "getting-started",
        title: "Get started",
        steps: [
          "My Profile opens with a few short steps for your first weeks: your phone and address, someone to call in an emergency, your TD1, and where to find leave and payslips.",
          "Do them in any order. Skip for now puts them away.",
          "To see them again, use the link below.",
        ],
        link: { label: "Getting started", href: "/me?start=1" },
      },
      {
        id: "say-thanks",
        title: "Say thanks, or turn small celebrations off",
        steps: [
          "On My Profile, choose Say thanks, type the person's name and write a few words.",
          "Only they see it. They can keep it to themselves, or show it to their department for 30 days.",
          "Your work anniversary shows only to you, on your own page, until you choose to show it.",
          "To turn these off for yourself, untick Show small celebrations at the bottom of the Thanks page.",
        ],
        link: { label: "Thanks", href: "/me/thanks" },
      },
      {
        id: "on-your-phone",
        title: "Use the app on your phone",
        steps: [
          "Open the link below on the phone. It has the steps to add the app to the home screen, for iPhone and for Android.",
          "If your organisation allows it, turn on alerts there. The phone then tells you when something is new, but never what it is.",
          "Alerts are for that one phone. Turn them off in the same place.",
          "Your theme, text size and animations follow you: set them once in the menu under your picture.",
        ],
        link: { label: "On your phone", href: "/notifications/phone" },
      },
      {
        id: "request-leave",
        title: "Request leave",
        steps: [
          "Open My Profile → Leave and choose Request leave.",
          "Choose the kind of leave and the dates; you see how many days it takes, what is left and when you are back at work.",
          "On the next step add a note, a document if one is asked for, and who covers for you if you know.",
          "Check who decides it, then choose Send request. The days are held for you while it waits.",
          "Open the request under Your requests to see who it is waiting on. If it is returned, correct it and send it again.",
          "You can withdraw it while it waits, or cancel approved leave before it starts. After that, ask HR.",
        ],
        link: { label: "Request leave", href: "/me/leave/new" },
      },
      {
        id: "read-payslip",
        title: "Read your payslip",
        steps: [
          "Open My Profile → Pay and choose a month. You can see it once payroll has released it.",
          "Gross pay is everything you earned: basic pay, allowances and any overtime.",
          "Deductions are taken from it: PAYE is income tax, NIS is National Insurance and Health Surcharge goes to public health care. Loans or other amounts you agreed to are listed too.",
          "Net pay is what is left, and what goes to your bank account.",
          "Year to date is the running total since 1 January.",
          "Open What each line means, above the payslip, for every line on your own payslip and what changed since the last one.",
          "If a figure looks wrong, choose New, then Ask for help, and say which month and which line.",
        ],
        link: { label: "My payslips", href: "/me/payslips" },
      },
      {
        id: "hand-in-td1",
        title: "Hand in a TD1",
        steps: [
          "The TD1 tells payroll which tax allowances to use. Without one you get no personal allowance, so more PAYE is taken.",
          "Fill in and sign the TD1 for this year. HR or payroll can tell you where to get the form.",
          "Give it to HR, or attach it on My Profile under Notes with HR.",
          "Tell HR whenever your allowances change, and hand in a new one when they ask for it.",
        ],
        link: { label: "My Profile", href: "/me#comments" },
      },
      {
        id: "my-appraisal",
        title: "Do your appraisal",
        steps: [
          "Open My Profile → Appraisals. The tab appears once HR has started one for you.",
          "Under Rate yourself, choose a rating for each line and add a comment where it helps. Save draft keeps your work; Submit ratings sends it.",
          "Your supervisor rates you separately. Neither of you sees the other's ratings until both have submitted.",
          "Your supervisor then sets the final ratings. Choose Accept the ratings, or Raise a query to say what you disagree with. You can raise only one query, so put everything in it.",
          "Last, read the appraisal, add any comments of your own and type your name to sign.",
        ],
        link: { label: "My appraisals", href: "/me/appraisals" },
      },
      {
        id: "my-td4",
        title: "Get your TD4",
        steps: [
          "Your TD4 shows what you were paid in the year and the tax taken from it. It is issued after the year ends, by 28 February.",
          "Open My Profile → Pay → TD4 to see it once payroll has issued it.",
          "If a figure looks wrong, tell payroll. A corrected one is marked Corrected.",
        ],
        link: { label: "My TD4", href: "/me/td4" },
      },
      {
        id: "ask-for-stock",
        title: "Ask for something from stock",
        anyOf: ["inventory.request"],
        steps: [
          "Open Resources → Needs attention → Stock requests and choose Ask for stock.",
          "Choose what you need and how many, say what it is for, then choose Send the request.",
          "Open the request to see whether it is approved, held for you or given out. You can withdraw it while it waits.",
        ],
        link: { label: "Stock requests", href: "/assets/attention?view=requests" },
      },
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
          "On My Profile, choose Update pay account and enter the new account twice.",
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
        id: "rate-appraisal",
        title: "Do an appraisal for someone in your team",
        steps: [
          "Open the appraisal from your To do. The six steps at the top show where it is and who acts next.",
          "Rate each line. Your draft saves as you go, and the employee sees nothing until you both submit.",
          "When both ratings are in, talk through any gap of 2 or more, then set the final ratings.",
          "The employee accepts them or raises one query. Then you both sign, HR checks it and it is approved.",
        ],
        link: { label: "To do", href: "/notifications" },
      },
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
          "Someone else in HR approves it under People → Drafts, which creates the record, or returns it with a note.",
          "Approving a new or returning person starts their onboarding, unless the entry says not to. Nothing is sent to people who already work here.",
          "A returned entry reopens with what you typed (Fix and resubmit); you can't approve your own, unless nobody else has ever had HR access, as when you first set up.",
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
        id: "run-payroll",
        title: "Run payroll",
        steps: [
          "Finance → Pay runs → New period: choose the month and who is being paid, then Create draft run. Employees and board members are paid in separate runs.",
          "Enter anything that is only for this month, then choose Calculate all. Whoever creates, changes or calculates the run can't approve it, so agree first who will approve.",
          "Check the problems the run lists. Someone who can't be paid has to be fixed first; the rest are for you to look at.",
          "Someone who did not prepare the run chooses Review and approve, looks it over, then Approve paysheet. The run's page names who can.",
          "Choose Post paysheet. This freezes the payslips for good, so check before you press it.",
          "On Payments, choose Prepare payments, download the payment list and pay everyone on the bank's website, then choose I've paid everyone. Paying by hand needs no second approval; a First Citizens file does.",
          "On Payslips, choose Release payslips (Release & email payslips when email is set up). Nobody sees their payslip before this.",
          "When everyone is paid, choose Close run. The run's own page always shows the next step.",
        ],
        link: { label: "Pay runs", href: "/payroll/runs" },
      },
      {
        id: "td4-year-end",
        title: "TD4s at the end of the year",
        steps: [
          "Open Finance → Payroll reports → TD4 and annual return and choose the income year, after December's pay is posted.",
          "Fix everything listed as to fix before filing, such as a missing BIR number, and read what is worth checking.",
          "Choose Generate drafts. Someone who did not generate them approves them, which freezes the figures.",
          "Choose Issue: each employee then sees theirs under My Profile → Pay → TD4.",
          "Download the e-Tax upload file and file the return with the IRD by 28 February. The app does not file it for you.",
          "Record the date and what the IRD said under The employer's return.",
          "To correct an approved TD4, open the employee's TD4 page and amend it. If you had already filed, file an amended return too.",
        ],
        link: { label: "TD4 and annual return", href: "/reports/payroll/td4" },
      },
      {
        id: "bank-changes",
        title: "Bank changes",
        steps: [
          "Finance → Bank changes lists accounts employees asked to change, and accounts payroll entered, imported or removed.",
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
          "Someone else on the assets team approves it under Resources → Needs attention → New entries, which adds it to the register.",
        ],
        link: { label: "New assets to review", href: "/assets/attention?view=entries" },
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
    id: "stock",
    title: "For the people who give out stock",
    anyOf: ["inventory.issue"],
    topics: [
      {
        id: "issue-stock",
        title: "Issue stock",
        steps: [
          "Open Resources → All items → Give out, and stay on Issue out.",
          "Type the machine, person or department it is going to. Picking a machine fills in its department.",
          "Type or scan the item and set how many. It tells you if a toner is not recorded as fitting the machine, or if there is not enough in stock.",
          "Check where it is issued from, then choose Issue. The stock count goes down straight away.",
          "For a project, a place or a batch you choose yourself, use the full Issue stock form.",
        ],
        link: { label: "Quick issue and receive", href: "/assets/inventory/quick" },
      },
      {
        id: "issue-request",
        title: "Issue what someone asked for",
        steps: [
          "Open Resources → Needs attention → Stock requests and choose the request.",
          "Once it is approved, choose Issue. What is held for it is given out in one movement.",
          "Anything still out of stock stays open. Hold it when it comes in, or choose Close the rest.",
        ],
        link: { label: "Stock requests", href: "/assets/attention?view=requests" },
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
  ).map((section) => ({
    ...section,
    topics: section.topics.filter((topic) => !topic.anyOf || viewer.canAny(...topic.anyOf)),
  }));
}

/**
 * Header Help link target for a page (PageHeader, RecordBand): the closest
 * guide section or "Words we use" entry, else the Guides page. First match
 * wins, so keep longer paths above their parents.
 */
const HELP_ANCHORS: readonly (readonly [prefix: string, anchor: string])[] = [
  ["/me/td4", "my-td4"],
  ["/me/leave", "request-leave"],
  ["/me/payslips", "read-payslip"],
  ["/me/payslip", "read-payslip"],
  ["/me/appraisals", "my-appraisal"],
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
  ["/payroll/runs", "run-payroll"],
  ["/payroll", "payroll"],
  ["/reports/payroll/td4", "td4-year-end"],
  ["/reports/payroll/nis-return", "nis"],
  ["/reports/payroll/nis-detail", "nis"],
  ["/reports/people/leave-register", "bradford-factor"],
  ["/assets/attention", "new-assets"],
  ["/assets/count", "stocktake"],
  ["/assets/inventory/stocktakes", "stocktake"],
  ["/assets/inventory/requests", "ask-for-stock"],
  ["/assets/inventory", "issue-stock"],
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
