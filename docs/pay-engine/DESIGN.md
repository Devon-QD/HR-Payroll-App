# Pay engine: design for approval (version 2)

*2026-12-15 · draft for the owner*

**Based on:**
- the v0.129.0 code;
- the Finance review (`docs/finance-review/FINANCE-UX-REVIEW.md`);
- research into international payroll products: Gusto, ADP, Xero, Sage, Rippling, Workday, BambooHR, Paylocity, Deel;
- the T&T statutory rules the app already uses.

**What changed since version 1**
- The owner's direction is built in: **Trinidad and Tobago first, the rest of the world second**, and simple to use.
- The back-pay tax error is fixed: arrears are taxed when paid.
- The filing deadlines and the TD4 date are corrected.
- The missing T&T rules are added.
- There is a section on manual settings.
- Each weak point found in review now has a remedy.

> Items marked **[confirm]** are legal or tax points to be checked with the organisation's accountant, the Board of Inland Revenue (BIR) or the National Insurance Board (NIB) before that step is built. Rates are never written into the code: they are dated settings you can see and edit.

---

## 1. Purpose and ground rules

The Pay engine runs payroll from start to finish:

- who is paid;
- calculating;
- checking;
- approving;
- paying;
- filing with the authorities;
- closing.

It exists **mainly for Trinidad and Tobago**, and must be complete and correct for T&T employers out of the box. Other countries are supported as a **secondary** layer through country packs (section 3), so an organisation with staff abroad is not stuck. Nothing about the international layer may make the T&T experience harder.

### Ground rules
1. **T&T is complete by default.**
   - A new T&T installation needs no tax setup beyond checking the rates the app ships with.
   - Other countries appear only when an organisation turns them on.
2. **Store nothing twice.**
   - Each fact has one owner table; totals and lists are worked out from it.
   - The only copies are deliberate frozen records: posted payslips, sent bank files and signed decisions.
3. **One rule, one place.**
   - These rules live in the engine: what a run can do next, who may approve, which runs a change reaches, and when something is due.
   - Pages, Home, To do and the calendar ask the engine instead of deciding for themselves.
4. **Every number explains itself.** Any amount opens "why this number":
   - its inputs;
   - the rate version used;
   - the dates;
   - what changed since last month.
5. **Simple first** (section 9).
   - One main action per step, in plain words.
   - Advanced and manual settings stay out of the way until needed.
6. **Nothing permanent without asking.**
   - Names are recorded on every two-person step.
   - Posted pay is never edited; it is corrected through a correction run.
7. **The same inputs always give the same result.** Each payslip records the inputs and rate versions it used.

---

## 2. Trinidad and Tobago compliance (the main purpose)

| Area | What the engine must do | Today | Plan |
|---|---|---|---|
| **PAYE** (Income Tax Act) | Cumulative method across the tax year, with the TD1 personal allowance and other allowances | Yes. Dated `PayeTaxConfig` and brackets; TD1 for this and next year | Keep. Add a check that blocks approval when a person has no TD1, unless someone confirms the no-allowance rate on purpose |
| **Back pay and arrears** | Taxed in the month they are **paid**, inside that month's year-to-date PAYE. Prior months are not recalculated for PAYE. **[confirm]** whether arrears from earlier years qualify for special relief | Back-pay feature exists | Arrears lines carry their "for" months for reporting and NIS, while PAYE is worked out on receipt. *Corrects version 1, which recalculated PAYE month by month* |
| **NIS** | Weekly earnings classes; contributions counted per Monday in the pay period; dated rate and ceiling changes (the published total for January 2026 is 16.2%: **[confirm]** against NIB); Class Z | Yes, weekly classes and Mondays; `NisEarningsClass`, `NisClassZRate` | Keep the weekly basis explicitly in the engine. **[confirm]** which weeks back-pay NIS belongs to |
| **Health Surcharge** | Weekly rate by earnings band | Yes, `HealthSurchargeConfig` | Keep |
| **Monthly remittance** | PAYE and Health Surcharge to the BIR by the 15th of the next month. NIS by the end of the month, and by the 15th of the next month at the latest (as the app's filing kit says) | Due dates written in two places, and they differ | One due-date source (`nis-return.ts` rules). Home stops reminding once a filing is marked paid |
| **NIS returns** | NI 184 and NI 187 lines from posted pay; amended returns after a correction | Built from posted slips | Corrections produce amended return lines automatically |
| **TD4** | Issued to each employee and filed by **28 February** of the following year; amended TD4 when posted pay changes after issue | Yes, `Td4Certificate`, due date 28 Feb | Checked every month so year-end holds no surprises. A correction after issue raises an amended TD4 to approve |
| **Minimum wage** (Minimum Wages Act) | Block pay below the national hourly minimum (TT$20.50 per hour since 1 January 2024 **[confirm]** in the current Order) | **Missing** | Dated minimum-wage rate setting, plus a check that blocks approval, using contracted hours |
| **Overtime and holiday pay** (Minimum Wages Order) | Over 40 hours a week or 8 hours a day: 1.5× for the first 4 hours, 2× for the next 4, 3× after that. Sunday (when not a normal workday) or a public holiday: 2× for the first 8 hours, 3× after. **[confirm]** | **Missing**: no hours input; overtime only as a typed amount | Section 2A: daily and hourly pay, time entry, overtime tiers worked out from dated settings |
| **Public holidays** | Holiday dates for overtime and pay-day moves | The calendar has holidays | The engine reads the same holiday table, so nothing is stored twice |
| **Severance** (Retrenchment and Severance Benefits Act) | Severance on retrenchment, based on years of service | **Missing**; only gratuity | Severance calculator on the leaving process, paid through an off-cycle run. **[confirm]** tax treatment |
| **Gratuity** | By contract and policy, with its tax bands | Yes | Accruals move to dated salary steps (they currently ignore salary changes) |
| **Maternity and sick pay** (Maternity Protection Act; NIS benefits) | Employer pay during maternity leave, and how it offsets NIS maternity and sickness benefits | **Missing** | Leave types carry a pay rule (full, half or none, and any offset); the engine applies it. **[confirm]** current rules |
| **Board and directors' fees** | Taxed as emoluments; NIS treatment differs | BOARD payee group exists | Keep; the rule lives in the T&T pack. **[confirm]** NIS position |
| **Local bank files** | ACH files for local banks; returned payments | Yes, ACH batches and returns | Payment status per person, holds, reissue after a second check |
| **Records** | Keep payroll records for the legal period (generally 6 years **[confirm]**). Personal data handled under the Data Protection Act | Backups exist; no retention rule | Retention setting that stops deleting payroll records inside the legal period; access to bank and tax identifiers is logged and masked |
| **Payslips** | Clear statement of pay and deductions | Yes, with small-print switches | Keep |

---

## 2A. Daily-paid and hourly-paid workers, with overtime

**What exists today (checked in the code)**
- **Monthly salary only.** Pay is built from the contract salary and its dated salary steps.
- **No pay rate per day or hour.** The only daily rate is one worked out from monthly salary, for deducting unpaid leave.
- **Contract hours:** contracts have `standardHoursPerWeek` and `fte`, but pay does not use them.
- **Pay frequency:** `PayrollProfile.payFrequency` and `PayrollPeriod.frequency` already allow WEEKLY, FORTNIGHTLY and BIWEEKLY. Runs are still only created monthly, and the period key is reserved for months.
- **Overtime:** an `OVERTIME` line code exists, but only as an amount typed onto a draft run. There are no hours and no rates.
- **NIS and Health Surcharge** are already weekly in T&T, so weekly pay fits them naturally.

**What the engine adds**

1. **Pay basis on the contract.**
   - Each contract is **Salaried (monthly)**, **Daily-paid** or **Hourly-paid**.
   - The rate is set per month, per day or per hour.
   - Rate history uses the **same dated salary steps**, with a unit added. Nothing is stored twice; back pay works the same way for all three.
2. **Pay frequency per payee group:** monthly, fortnightly or weekly.
   - Daily and hourly workers are usually weekly or fortnightly.
   - A run covers one frequency.
   - Period keys extend to weeks and fortnights, e.g. `2026-W51`.
   - PAYE stays cumulative over the tax year, counted in weeks or fortnights for those runs **[confirm]**.
3. **Time entry for each period, kept simple.**
   - **Daily-paid:** days worked. You can tick days on a small calendar or type a number.
   - **Hourly-paid:** hours per day, from a grid of the period's days.
     - Sundays and public holidays are marked automatically from the holiday table.
     - Most weeks the grid can be filled with "same as contract hours" in one click.
   - **Upload:** a CSV from a clock-in system can be imported. Any line that doesn't match a person is listed, never guessed.
   - **Approval:** a supervisor submits the period's hours and someone else approves them, through Governance's `timesheet` subject. Only approved time reaches the run.
   - **Late changes:** if hours change after posting, the difference goes into a correction or the next run as arrears. Nothing posted is edited.
4. **Overtime worked out by the engine, using the T&T Minimum Wages Order rates** **[confirm]**. The rates are dated settings, never fixed in the code.

   | When | First band | Next band | After that |
   |---|---|---|---|
   | Over 8 hours on a working day, or over 40 hours in the week | 1.5× for 4 hours | 2× for 4 hours | 3× |
   | Sunday (when not a normal working day) or a public holiday | 2× for 8 hours | — | 3× |

   - **No double counting:** an hour already counted as daily overtime is not counted again towards the weekly total **[confirm]**.
   - **Payslip detail:** each overtime line shows its hours, its rate and why it applies, for example "Public holiday, 25 Dec".
   - **Salaried staff can also get overtime.** Their hourly rate comes from salary ÷ contract hours (monthly × 12 ÷ 52 ÷ weekly hours **[confirm]**), and the same tiers apply when they record overtime hours.
   - **Opt-out:** a contract can be marked "no paid overtime", e.g. managers, if the law and the contract allow it **[confirm]**.
5. **Minimum wage check** (blocks approval).
   - **Hourly-paid:** the hourly rate must be at least the national minimum.
   - **Daily-paid:** the daily rate divided by the contracted hours per day must be at least the minimum.
   - **Salaried:** the monthly pay divided by contracted hours must be at least the minimum.
   - The check uses the minimum-wage rate in force on each day of the period.
6. **Leave and holidays for daily-paid and hourly-paid workers.**
   - Paid leave and public holidays are paid at the person's normal daily rate, or normal daily hours × hourly rate, following the leave type's pay rule.
   - Unpaid days are simply not entered.
7. **Manual settings** (section 6) gain:
   - an hours or days override for a period;
   - an overtime rate override for one person;
   - a one-off "no overtime this period" flag.

   Each needs a reason and a second person, like every other manual setting.

**What stays simple**
- Salaried organisations never see time entry.
- Hourly staff appear in the same review workspace. Their row shows hours and overtime beside the pay, with the same "why this number".

### The flow for the user (mockup E, "Hours entry")
1. Open the person, or the weekly run, and choose **Hours**.
2. Type the hours for each day, or press **Same as contract hours**. Holidays and Sundays are already marked.
3. As you type, the right-hand panel shows everything worked out:
   - normal pay;
   - each overtime band with its hours and reason;
   - gross pay;
   - PAYE, NIS and Health Surcharge, each with its reason;
   - net pay.
4. Press **Submit hours for approval**.
5. Once approved, the hours flow into the run. There is no separate tax step.

The user never works out tax, overtime or NIS. They only enter what happened.

---

## 2B. A thorough and robust engine behind a simple screen

The screen stays simple because the engine does the checking. These are the engine's guarantees.

**Correct by construction**
- **One calculator.** The hours screen, the run, the Payroll Calculator page and "why this number" all use the same calculation. The preview on the hours screen is therefore exactly what the payslip will say.
- **Exact money.** All amounts are decimals, never floating point. Rounding to the cent happens once, at the defined point for each line. The leftover cent goes on base pay, as it does today.
- **Dated rules.** Every rate is looked up by the date it applies to: tax, NIS, Health Surcharge, minimum wage and overtime bands. A week that spans a rate change uses each rate for its own days.
- **Nothing silently guessed.** Missing inputs block the person and say why: no rate, no TD1 decision, unknown NIS class or unapproved hours. Unknown is never treated as zero.

**Input checks on the hours screen**
- Hours must be between 0 and 24 a day, in steps of 0.25.
- A day over 16 hours asks for confirmation.
- Hours on a day the person was on leave, suspended, or outside their contract dates are refused, with the reason.
- A clock-in CSV upload is checked line by line. Unmatched people or dates are listed and never guessed. The same file uploaded twice is recognised, so nothing is counted twice.

**Safe under pressure**
- **Locking.** Two people can't change the same run at once (run lock).
- **Double clicks** and repeated requests do nothing twice.
- **Fingerprints.** Approval is tied to a fingerprint of the figures. If anything changes after approval, the approval is cleared and the reason is shown.
- **Restart-safe jobs.** Background jobs resume after a restart or update. Approve and Post always recalculate as a final check.
- **Lost-message protection.** Follow-ups are written in the same transaction as the change (outbox) and retried until delivered.

**Proven by tests before each release**
- **Worked examples.** A fixed set of worked T&T examples with known answers, each checked against the published tables:
  - monthly, weekly and fortnightly pay;
  - each NIS class boundary;
  - Health Surcharge at and around its threshold;
  - TD1 present and absent;
  - mid-year starters;
  - every overtime band, holidays and Sundays;
  - minimum wage at and just below the limit;
  - back pay;
  - corrections.

  The accountant can add cases to this set.
- **Rule tests** that must always hold:
  - net = gross − deductions;
  - no negative tax;
  - overtime hours never exceed hours entered;
  - year-to-date totals equal the sum of the posted slips;
  - TD4 equals the sum of the year's posted pay.
- **Parallel run before switching.** For at least one real month on staging, the new engine runs beside the current one. Every difference must be explained before production uses it.
- **Year-end rehearsal.** The TD4 and NIS returns are produced from staging data and compared with the posted totals.

---

## 3. International support (secondary): country packs

Everything tied to one country's law lives in a **country pack**. T&T is the first and complete pack. A pack contains:

- **Calculators:** how income tax, social security and similar items are worked out.
- **Rate tables:** dated and versioned.
  - The T&T pack keeps the existing tables (`PayeTaxConfig`, `NisEarningsClass`, `HealthSurchargeConfig` and the rest). They already carry a `countryCode`, so nothing is copied.
- **Filing calendar:** returns and their due dates.
- **Forms and exports:** TD4, NI 184 and NI 187 for T&T.
- **Labour rules:** minimum wage, overtime tiers, leave pay rules, severance.
- **Bank file formats.**
- **Payslip legal text and rounding rules.**

**For countries without their own pack,** a **General pack** lets an administrator set up simple rules, each dated and approved like a rate change:

- a percentage up to a cap;
- brackets;
- a fixed amount;
- whether the employee or the employer pays.

This covers most small foreign payrolls without custom code. Filing dates are set by hand.

**People and money**
- Each employee has a **work country**, which defaults to the organisation's own: T&T.
- A pay run is for **one country and one currency**. Most organisations will only ever have T&T runs.
- An employee's pay currency can differ from the organisation's default currency (`defaultCurrency` is already TTD).
- Reports convert to the reporting currency using an exchange rate set for each run. That rate is stored once, on the run.

**Simplicity guard**
- Until a second country is turned on, no country or currency choice appears anywhere.
- T&T users see exactly what they see today, minus the problems.

---

## 4. Common problems with local payroll software, and our fixes

| Problem typical of local or desktop payroll | Our fix |
|---|---|
| **Budget changes need manual rate edits or a paid vendor update, often late** | Rates are dated versions. New T&T rates arrive with app updates as a **proposed** version. An administrator sees which runs and people it affects, then accepts it. They can also enter it by hand on budget day. Nothing changes silently |
| **One computer, one user, files on a local drive** | Web-based with roles, two-person approval, and server backups that can be downloaded and restored |
| **Mistakes found after posting need risky manual reversals** | Linked correction runs that pay or recover only the difference. Amended NIS lines and TD4 are produced automatically |
| **Year-end TD4 scramble** | TD4 is built from posted pay and checked every month |
| **NIS returns re-typed into the NIB format** | NI 184 and NI 187 lines are produced from posted pay |
| **Excel used for checks and reports** | Built-in checks before approval, a comparison with last month showing reasons, and every report available as an Excel download |
| **No audit trail; anyone can change anything** | Every change recorded with name and reason; manual figures need a second person |
| **Payslips printed or emailed by hand** | Payslips released in bulk by email, with delivery tracking and resending |
| **Bank file problems; returned payments tracked on paper** | ACH files, return codes, holds, and reissue only after a second check of the bank details |
| **Vendor needed to explain a figure** | "Why this number" on every amount |
| **Mid-year starters taxed wrongly** | Earlier employers' pay and opening year-to-date figures go into the cumulative PAYE |
| **Minimum wage and overtime checked by hand** | Checks that block approval, and tiered overtime worked out from dated settings |
| **Mid-year leave changes not reaching payroll** | Unpaid leave, suspensions, TD1 and salary changes mark the draft "out of date" and it recalculates |

---

## 5. How the engine fits together

```
 Contracts & salary steps ─┐                         ┌─► Home "Needs you", To do
 Leave & holidays ─────────┤                         ├─► Calendar (cut-off, pay day, filing dates)
 TD1, prior employment ────┤   ┌─────────────────┐   ├─► Notifications & email (outbox, retried)
 Country pack (T&T) rates ─┼──►│   PAY ENGINE    │───┼─► Payslips, bank files, GL journal
 Hours & overtime (opt.) ──┤   │ intake → calc → │   ├─► NIS returns, BIR remittance, TD4
 Recurring items, loans ───┤   │ checks → approve│   ├─► People Lifecycle (final pay, severance)
 Expenses (approved) ──────┤   │ → pay → close   │   └─► Audit (one correlation id per run)
 Manual settings ──────────┘   └────────┬────────┘
                         Governance engine (who approves, cover, signatures)
```

- **The run:** one state machine.
  - The states are Draft → Submitted → Approved → Posted → Paid → Reconciled → Closed, plus Cancelled.
  - Pages ask `allowedMoves(run, person)`, so buttons appear only when the move is allowed, or show the reason when it isn't.
  - Two-person approval comes from the Approval policy alone. The server setting and the guessing from audit text are removed.
- **Calculation:**
  - One calculator, the existing `assemblePayslipPreview` and its statutory libraries, chosen by country pack.
  - The inputs loader needs no signed-in session.
  - Each payslip stores a fingerprint and a trace of its inputs.
  - Only people whose inputs changed are recalculated.
- **Intake:**
  - Other modules report changes through the outbox, written in the same transaction, so nothing is lost.
  - Expenses no longer writes pay lines directly.
- **Checks:**
  - One list of problems, each with a code, a severity (blocks, check, or information), a plain reason and a fix link.
  - Rule-based rather than statistical: with about 20 people, statistics mislead.
  - The same list appears on the run page, Finance home, Home and To do.
- **Approvals:**
  - Pay run, payment file, TD4, gratuity and manual settings become Governance subjects, gaining cover and delegation.
  - Each process is switched over by an administrator, as leave was.
- **Line codes:**
  - Every pay line has a code: earning, statutory deduction, voluntary deduction, employer cost, expense, arrears or correction.
  - The journal, TD4 and payslip use the code; labels are display text only.
- **Background jobs:**
  - A job table records status, attempts, progress and errors.
  - Jobs **survive restarts**: an unfinished job is picked up again by the next scheduler pass.
  - Recalculation at Approve stays as the final safety net.

---

## 6. Manual settings (setting anything by hand for one person)

Payroll must always be correctable by hand. **Every manual setting needs:**
- a reason;
- an approver who is not the person who entered it;
- dates it applies from and to;
- a record in the audit trail.

It appears in the problem list ("Manual figure in use, approved by …"), so nobody is surprised at approval.

| Setting | Status |
|---|---|
| PAYE, NIS (employee and employer), Class Z and Health Surcharge amount for a month, the rest of the year, or until the contract ends | Exists |
| Tax-year adjustments, with reason code and reference | Exists |
| Tax treatment of a pay item for one person | Exists |
| Annual PAYE projection | Exists |
| Opening year-to-date figures and earlier employers' pay | Exists |
| Recurring items (loans, credit union) | Exists |
| One-off earning or deduction on a draft run | Exists |
| Bank split and outside payees | Exists |
| Leaving a person out of a run, or suspending them | Exists |
| **NIS class chosen by hand** | **New** |
| **Minimum-wage exemption for one person** (e.g. an apprentice, if the law allows) **[confirm]** | **New** |
| **Overtime hours and rate override** | **New** |
| **Country and currency for one person** (international only) | **New** |

All manual settings share **one approval rule**: the Approval policy. Today each has its own hand-written check, and those are removed.

---

## 7. Weak points of this design, and their remedies

| Weak point | Remedy |
|---|---|
| The bank check would compare our own file with our own figures | Import the bank statement (CSV), or have a person confirm settlement with their name and date. Reconciled means matched to the bank, not to ourselves |
| Background jobs inside the app container can stop during an update | The job table is resumed by the scheduler; Approve and Post recalculate as a safety net |
| A fault in Governance could block pay day | A documented emergency route: two named officers can approve on the existing Approval policy path, with a reason, and it is flagged in the audit |
| Statistical "large change" checks are noisy for small staff numbers | Rule-based checks with the reason found; thresholds can be set |
| Old posted lines have labels only | One-time mapping of old labels to codes, added alongside and never overwriting; unmapped lines are listed for a person to classify |
| Large scope; old and new paths overlap for a long time | Each step names the old code it removes; nothing is left half-switched |
| The three-pane review is cramped on small screens | Panes stack on narrow screens; "why this number" opens as a full-screen sheet on phones |
| The journal is only an export | Keep the export (Excel and CSV) for now; an accounting link is a later, separate decision |
| Country packs could clutter T&T screens | Hidden until a second country is turned on (section 3) |

---

## 8. Data: what changes

**Added** (all additive):
- run fingerprint, "Submitted" state and Paid status;
- line codes;
- payslip input fingerprint and trace;
- payroll job table;
- check acknowledgements;
- outbox topics;
- dated minimum-wage and overtime settings;
- optional hours entries;
- severance settings;
- leave pay rules;
- work country and pay currency on the employee;
- run currency and exchange rate;
- General-pack rule table, used **only** for countries without their own pack, so T&T rates stay in their existing tables;
- retention setting;
- bank statement import.

**Duplicates removed:**
- Gratuity accruals read dated salary steps.
- The expense-to-line link is kept on one side only.
- The ledger amount is worked out when read, and only written when filed.
- Period status is derived from its runs.
- Draft totals are calculated, and frozen only at posting.
- One function creates both regular and supplemental runs.

**Never changed:** posted payslips, sent bank files, signed decisions and existing hand-entered data.

---

## 9. Keeping it simple

- **One main button per step:** for example "Calculate", "Send for approval", "Approve", "Send bank file", "Mark filed".
- **A step bar** shows where the run is (Inputs → Calculate → Review → Approve → Pay → File → Close).
- **Problems come with the fix:** each problem says what is wrong, why it matters and where to fix it, in plain words with no codes.
- **Only what applies is shown.**
  - Organisations with no hourly staff never see overtime.
  - Single-country organisations never see currency.
  - Manual settings sit under "More" on the person's page.
- **Good defaults.**
  - T&T rates, deadlines, payslip layout and the approval policy are ready on a new installation.
  - Most months the run is: review problems, approve, send bank file.
- **Nothing hidden from the approver.** Manual figures, acknowledgements and out-of-date warnings are always listed.
- **Same words everywhere:** one name for each thing across Finance, Home, To do and the calendar.
- **One calendar for the whole app** (owner rule).
  - Payroll does not get a calendar of its own. The engine adds its dates to the **existing calendar** (`get-calendar-events.ts`, shown on People → Leave → Calendar) under the existing `payroll` event kind:
    - cut-off;
    - hours due;
    - approval due;
    - pay day for each payee group;
    - bank file date;
    - filing due dates;
    - TD4 date.
  - **Only the people allowed to see payroll** see these dates. This uses the existing `canViewPayroll` gate.
  - Each type of date can be switched on or off in the calendar's switches, like birthdays and contracts today.
  - Finance's "Payroll dates" button opens that same calendar with only payroll dates switched on. Nothing is stored or drawn twice.
  - The calendar today shows only the newest open run's period end; the engine replaces that with the full set above.

---

## 10. Build steps

Each step is its own release through staging, with your OK before production.

| Step | What | Visible result |
|---|---|---|
| 1 | Engine core: state machine, `allowedMoves`, one two-person rule, preparers recorded, line codes added alongside labels | Buttons only when allowed, with a reason |
| 2 | Job table and background runner (restart-safe); recalculation, PDFs, bank files and post follow-ups move to jobs | Fast saves, progress, retries |
| 3 | Inputs loader without a session; fingerprints; "out of date"; intake from salary, TD1, leave, suspensions, recurring items and expenses | Drafts stay current |
| 4 | Problem list engine, including the **T&T checks**: no TD1, minimum wage, bank changed after a return, ceilings, ended contracts | One list everywhere |
| 5 | **Daily and hourly pay** (sections 2A and 2B): pay basis and rate on the contract; weekly and fortnightly runs; the hours entry screen (mockup E) with CSV upload; hours approval as a Governance `timesheet` subject; overtime bands; minimum-wage check for each pay basis; worked-example tests **[confirm overtime rules first]** | Enter hours and the engine works out overtime, PAYE, NIS, Health Surcharge and net pay |
| 6 | New screens: Finance control room and review workspace with "why this number" | The new interface |
| 7 | Governance subjects: runs, payment files and TD4, then gratuity and manual settings; emergency route | Finance approvals with cover and delegation |
| 8 | Corrections and back pay (arrears taxed on receipt; amended NIS lines and TD4; late hours changes) **[confirm first]** | Guided corrections |
| 9 | Payments: holds, returns, reissue, bank statement import | Payment status per person; real reconciliation |
| 10 | Close and filing: one due-date source, real close gates, ledger fixes, monthly TD4 check, retention | Correct reminders; proper close |
| 11 | Other T&T labour rules: severance, and leave pay rules (maternity, sick, holidays for daily-paid and hourly-paid workers) **[confirm first]** | Severance and maternity handled in the app |
| 12 | Remove duplicates and old code paths | One source each |
| 13 | **International (secondary):** country pack framework, General pack, work country and currency | Foreign staff supported; T&T unchanged |

---

## 11. Decisions (owner, 2026-12-15: "use your recommendations")

1. **Interface:** A for the Finance home, and B with C's step bar for each pay run. Payroll dates go on the shared calendar (D), not a separate calendar.
2. **Approvals into Governance:** each process is switched over by an administrator, one at a time, as was done for leave.
3. **Second approver over an amount:** not switched on now.
   - Step 7 builds it as an optional Approval policy condition (`amount`), off by default.
   - An administrator can turn it on later and set the amount.
4. **Order:** steps 1–4 first, then daily and hourly pay (step 5), then the new screens (step 6).
5. **Accountant review:**
   - The organisation's accountant confirms the **[confirm]** items.
   - The overtime and pay-frequency points must be confirmed before step 5 goes to production.
   - Back pay must be confirmed before step 8, and severance and maternity before step 11.
   - Steps 1–4 do not depend on them.
6. **Pay frequencies for daily and hourly pay:** both weekly and fortnightly. The engine handles monthly, fortnightly and weekly the same way; each run covers one frequency.

## 12. Progress

- Step 1 (move rules, one two-person rule): v0.130.0.
- Step 1b (pay line codes): v0.131.0.
- Step 2 (background jobs with progress, retries, restart safety; rate-change recalculation and posted notices): v0.132.0. Later steps add their slow work as new job kinds (PDFs, bank files, emails).
- Step 3 (open runs stay current: dry-run comparison every 5 minutes, drafts refreshed with reasons, approved runs held; line-level change detection): v0.133.0. Intake by outbox and expenses no longer writing lines directly are left to step 12; comparing figures covers every input without them.
- Step 4 (one problem list: run page, Pay runs list, Home; T&T checks no TD1, minimum wage with a dated setting, bank changed after a payment file, ended contracts): v0.134.0. NIS ceiling and lowest-class checks move to step 5.
- Step 5 is split: 5a pay basis on the contract (month, day, hour) with its rate in the dated salary steps, minimum wage per basis; daily and hourly held out of runs until 5c: v0.135.0. Next 5b weekly and fortnightly runs, 5c hours entry and overtime, 5d CSV upload and NIS checks.
- Owner 2026-12-15: hours entry in monthly runs comes before weekly and fortnightly runs (those wait for the accountant on weekly PAYE). Overtime is a detailed owner-editable setting (when it applies, multiple or set amount, bands; add, edit, delete): v0.136.0 with the engine and Try it. Next: hours entry pays daily and hourly staff in monthly runs (v0.137.0).
- Hours entry in monthly runs (time sheets per person per month, approval by somebody else, approved hours paid with overtime from the rules; unapproved hours leave the person out of the run with the reason): v0.137.0. Next: 5b weekly and fortnightly runs once the accountant confirms weekly PAYE; CSV upload; paid leave and holidays for hourly staff.
- Hours from a spreadsheet (month template, grid or list upload, checked person by person, approved hours never changed by a file): v0.138.0.
- Paid leave and unworked public holidays for daily-paid and hourly-paid staff, paid as normal days at the contract rate (holiday pay a switch on the overtime rules, default on, to confirm with the accountant): v0.139.0.
- NIS checks: a missing NIS schedule refuses the payslip; pay runs flag earnings below the lowest class and note who is capped at the top class: v0.140.0.
- Pay rules as settings, first batch (Pay rules page, daily-overtime-counts-weekly switch, per-contract no overtime, per-person minimum wage exemption); the remaining fixed rules are listed in FIXED-RULES.md: v0.141.0.
- Pay rules batch 2: part months and unpaid leave deductions as choices: v0.143.0.
- Pay rules batch 3: PAYE refund in payroll and the travelling allowance limit as choices: v0.145.0.
- Pay rules batch 4: gratuity counts included allowances and part months by days, as Gratuity policy choices: v0.147.0.
- Pay rules batch 5: unused leave paid out at contract end, a choice on each leave type: v0.149.0.
- Pay rules batch 6: limit on loans and other deductions, with loan balances lowered by what was actually taken: v0.151.0.
- Pay rules batch 6: pay while on leave in steps per leave type, and an editor for deductions by group: v0.158.0.
- Pay rules batch 7: severance on retrenchment (Retrenchment and Severance Benefits Act defaults): v0.160.0.
- Pay rules batch 8 (step 8, back pay): taxed when paid by default, on the next regular payslip; correction-run way kept as an option: v0.162.0.
- Pay rules batch 9: overtime week start day and hours unit on the Overtime rules: v0.164.0.
- Release A (tax and NIS): unpaid leave before tax (owner's choice), mid-year PAYE, NIS estimate weeks, NIS weeks, NIS class basis on Pay rules; NIS benefit taken off pay per leave type: v0.165.0.
- Release B (gratuity and leave): unpaid leave in the gratuity base, years rounding and early-exit months on the dated Gratuity policy; weekend between leave days per leave type; part months and service months on Leave year: v0.166.0.
- Release C (dates and housekeeping): filing due dates, long day and gratuity reminder days on Pay rules; keep posted payroll N years (Security switches); December pay date warning: v0.167.0. Probation warning days left for a cleanup first.
