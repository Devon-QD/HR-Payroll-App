# Phase B visual refresh — round 4: clean record ("every fact once")

Built from the owner-approved mock-up (2 Dec 2026):
`docs/hr-rebuild/mockups/index.html`, screens `profile3` and `profile3-phone`
(PNGs `18-profile-clean.png`, `18-profile-clean-emerald.png`,
`19-profile-clean-phone.png`). Target release: **v0.13.0**, after the v0.12.2
help-desk / direct-message deletes.

**Rule: every fact appears once, in its natural home.** The band says who or
what the record is, the quick facts rail holds the at-a-glance facts, and the
main area holds only the remaining details.

## Sheets

Taken on 2 Dec 2026 with Playwright 1.65.1 (Chromium) against two `next dev`
servers sharing one **throwaway Postgres** (`record_v4_shots`): `prisma/seed.ts`,
access roles, leave types and the fictional people in
`scripts/record-v4/screenshot-fixtures.ts` (it refuses to run on any other
database). No staging or production data was used. Pages were fully hydrated
(captured from `localhost` inside the server's network).

- **Before**: `2f4e72c` (v0.12.1 line, the base of this branch).
- **After**: this branch.

Each sheet is a 2×2 grid: Before | After across, **Trust Blue** and **Modern
Emerald** down. Desktop 1440px wide at 50%; phone 390px at 75%. Phone pages
were checked for horizontal scroll: none at 390px on any of the six pages.

| Sheet | Route | Signed in as |
|---|---|---|
| `01-my-profile-{desktop,phone}.jpg` | `/me` | employee-only account |
| `02-employee-record-{desktop,phone}.jpg` | `/people/employees/[id]` | HR administrator |
| `03-contract-{desktop,phone}.jpg` | `/people/employees/[id]/contracts/[contractId]` | HR administrator |
| `04-asset-{desktop,phone}.jpg` | `/assets/[id]` | HR administrator |
| `05-pay-run-{desktop,phone}.jpg` | `/payroll/runs/[id]` | HR administrator |
| `06-leave-request-{desktop,phone}.jpg` | `/people/leave/[id]` | HR administrator |

Reproduce: `scripts/record-v4/capture.mjs <before|after> <url> <out> <ids.json>`
then `python3 scripts/record-v4/make-sheets.py <out> <this folder>`.

## Shared components (`src/components/record/`)

| Component | What it is |
|---|---|
| `CalmCard` (`detail.tsx`) | 1px border, 12px radius, **no shadow**, 15px title, 16px muted icon (no tinted icon tile), optional action link on the right. `SectionCard` is kept as a deprecated alias with the same look, so older callers (help-desk ticket) turn calm without edits. |
| `DetailList` / `DetailItem` | A real `<dl>`: plain muted label above plain value text. 3 columns on wide screens, 2 on tablets and phones, 1 below 360px. Empty values show a muted "—". |
| `MissingDetails` | One line, "**3 details missing** · work email, preferred name, emergency contact · Add". Replaces every "Not provided" box. HR gets **Add** (to the edit form); self-service gets "Ask HR to add them" (Help & requests). |
| `EmptyLine` | "Not added yet. Add emergency contact". |
| `QuickFacts`, `QuickFactsGroup`, `QuickFact`, `QuickFactPerson`, `QuickFactMeter` | The 232px sticky rail: small uppercase group headings, label left / value right rows, a person line (avatar, name, title), slim meter. Below 1024px it is a collapsible **Quick facts** card (starts folded on phones and tablets). |
| `SpanBar` (+ pure `spanBarModel`) | Slim 8px term bar: probation in warning tint, rest of the term in primary tint, a today marker; labels "Started …  Today  Ends …". Nothing for open-ended terms. |
| `RecordFootnote` | "Pay and allowances are on **Contracts and Payslips** · past changes on **History**." |

Band (`RecordBand`, round 3) is toned down in CSS: 150px tall, 136px photo
(was 208), 32px title (was 38), body starts 44px below the band, rail 232px
with a 32px gap. Employee records drop the employee-number eyebrow. The
`Rail*`, `IconTile`, `Field` and `FieldGrid` exports are removed.

`RecordSectionHead` (non-Overview tabs) is now a plain 18px title with a
small muted icon. The **Overview** tab has no heading at all (the active band
tab already names it).

### Guard against read-only boxes

`src/components/record/read-only-boxes.test.ts` (runs with vitest, beside the
token lint) fails when:

- any source file uses the retired grey value-box classes (`nx-field-*`);
- `record-shell.tsx` exports `Field` / `FieldGrid` again;
- a record page (any file importing the record components) renders an
  `Input` / `Textarea` with `readOnly`.

Input styling stays for real form inputs only.

## Pages

### Employee record (HR, all tabs) and My Profile

Same frame for both (`EmployeeRecordFrame`).

- **Band**: name; job title · department; status chips (status, employment
  type or "Board member"). Photo 136px. Actions: HR **Edit profile** (not for
  board members) plus the existing ⋮ menu; self-service **Request a change**
  (still "Coming soon", unchanged).
  Removed: the employee-number eyebrow and "reports to …" from the subtitle.
- **Quick facts rail**: employee #, hired (or appointed) date · tenure, phone,
  work email, local time; **Manager** (avatar, name, title; "vacant" /
  issue note when unresolved); **Leave** (vacation "N days left" + meter,
  sick "N days left"). No manager or leave for board members.
- **Overview body** (`EmployeeProfile`):
  1. Needs-attention strip (unchanged rules; the self-service balance and
     payslip rows were dropped because the rail / Payslips already show them).
  2. `MissingDetails` line.
  3. **Employment**: contract (the contract's type · length, e.g.
     "Fixed-term · 3 years"),
     term, probation ("Ends 1 Jan 2027" + days badge), category for
     non-employee payees, termination date when set, HR-only **Leave
     workflow** with Assign; `SpanBar`. HR action: Change / Assign position.
  4. **Personal**: legal name, preferred name, date of birth · age, personal
     email, address.
  5. **Emergency contact**: name, relationship, phone, or "Not added yet ·
     Add emergency contact" (HR link jumps to the field on the edit form).
  6. **Identity & statutory**: NIS, BIR and ID number **masked** ("•••• 5849")
     with **Reveal** / Hide.
  7. Footnote naming where pay and history live for this viewer.
- **Moved off the Overview**: salary and allowances (Contracts / Payroll /
  Payslips tabs), the Current employment pulse (folded into the rail and
  Employment card), the Timeline / Recent activity (new **History** tab),
  "Need help?" and the announcements panel (dashboard and Help & requests),
  the "Overview" heading.
- **New History tab** (`/people/employees/[id]/history`, `/me/history`):
  the employment span graph and **every** activity event (the Overview used
  to show the last 3), with the HR quick actions (request leave, renew, open
  file). Hidden for board members.

#### Identity reveal (new, audited)

The live v0.12.0 profile showed NIS / BIR / ID numbers in full. Round 4 sends
only the mask to the browser; **Reveal** calls the server action
`revealEmployeeIdentity` (`src/modules/hr/actions/reveal-employee-identity.ts`):

- **Who**: exactly the viewers who could read the full value before (own
  record with `people.profile.view_own`, or `people.directory.view` /
  `people.manage`), scoped to the session organisation.
- **Audit**: every reveal writes an `AuditEvent` (`moduleKey: hr`,
  `action: REVEAL`, `entityType: Employee`) with the field name and only the
  last four characters; IP, browser and host from the request.
- Values of 4 characters or fewer show as "••••" so a mask never equals the
  value.

### Contract

- **Band**: job title; "employee name" (self-service: "Your employment
  contract"); chips for status, type, collected, amended-after-collection,
  probation. The contract-number eyebrow moved to the rail.
- **Rail**: contract #, start, end, time remaining (when near), probation
  end (the countdown is the band chip); employee (photo, #); pay (base, allowances / month,
  monthly gross, annual gross); paperwork (signed, collected date).
- **Body**: **Contract** card with contract action, job description (+ HR
  "Change job description"), document reference, notes and the `SpanBar`;
  allowances; gratuity; lifecycle, versions and leave-year sections as before.
  The **Compensation summary** card is gone (its three figures were rail
  facts; allowances / month joined the rail). Position, dates, signed,
  collected and base salary no longer repeat in the body.

### Asset

- **Band**: product name; type · category; status, condition and overdue
  chips. The asset-number eyebrow and "with <custodian>" moved to the rail.
- **Rail**: asset #, tag and serial (each with Copy), warranty; custodian
  (person, since · days held, loan due); purchased, cost (not for
  self-service) and location when a person holds it.
- **Body**: one **Details** card (device name, received, supplier, supplier
  ref; brand and model are the band title), notes, and the "N details missing · Update record"
  line in place of the old "Not recorded" panel. The Custody card and the
  lifecycle tab's "Current custody" / "Assignment duration" tiles are gone
  (rail facts).

### Pay run

- **Band**: period name; kind · payee group · period dates; status chip only
  (the dates chip and the "run # · section" eyebrow are gone).
- **Overview rail**: run #, people; gross, deductions, net; created, approved,
  posted. The Period group is gone (band title and subtitle).
- **Overview body**: the 7 metric tiles are replaced by one **Withholdings**
  card (PAYE, NIS employee, health surcharge, sourced-from); status, gross,
  deductions and net were repeats of the band and rail.
- Print routes (`/print`, `/pdf`) bypass the shell and are unchanged.

### Leave request

Moved onto the record frame (it had a page header and a grey summary box).

- **Band**: leave type; dates; status chip; Who's Out and the ⋮ / delete
  menu.
- **Rail**: request #, working days, submitted; employee (name, position, #,
  link); balance (this year, rolled over, remaining, with the year and
  roll-over notes).
- **Body**: **What's next** card (title, detail, acknowledge / decide /
  return forms, Correct and resubmit) — the duplicate status badge is gone;
  **Request** card (code · category, contract, supporting documents, reason,
  comment — the "Request notes" disclosure folded in); **Approver context**
  (department overlap, requested / after approve / after reject; entitlement,
  remaining and the docs line are no longer repeated); the workflow **Route**
  timeline, restyled as a calm card with the same `workflow-route`,
  `workflow-step` and `workflow-history` test ids; supporting documents and
  withdraw / cancel as calm disclosures.

### Help desk ticket, announcements

The ticket view uses `SectionCard`, which now renders the calm card, so it
picks up the round 4 look without edits (the help-desk session is changing
that file for v0.12.2). Announcement detail does not use record-style cards
and is unchanged.

## Duplicate-fact audit

Each fact and its single home after round 4 ("before" = where v0.12.0 showed
it).

### Employee record / My Profile

| Fact | Before (v0.12.0) | Single home now |
|---|---|---|
| Name | band title, Basic information (first/middle/last) | band title; legal name in **Personal** (full legal form) |
| Employee # | band eyebrow, rail Job group, Basic information, header description | **rail · Quick facts** |
| Job title | band subtitle, rail Job group, Employment information, Current employment pulse, Current contract | **band subtitle** |
| Department | band subtitle, rail Job group, Employment information, pulse | **band subtitle** |
| Manager | band subtitle ("reports to"), rail Manager card, Employment information, pulse | **rail · Manager** |
| Status | band chip, Basic information, Employment information | **band chip** |
| Employment type | band chip, rail note, Employment information | **band chip** (the Employment card shows the *contract's* type and length, e.g. "Fixed-term · 3 years") |
| Hire date + tenure | rail, Employment information | **rail · Quick facts** |
| Phone | rail, Basic information | **rail · Quick facts** |
| Work email | rail, Basic information | **rail · Quick facts** (or listed as missing) |
| Local time | rail | **rail · Quick facts** |
| Vacation balance | rail, Needs attention ("N days available"), ESS leave table | **rail · Leave** |
| Sick balance | ESS leave table only | **rail · Leave** |
| Contract dates / probation | pulse, Current contract, Timeline span, attention item | **Employment card** (+ `SpanBar`); HR attention item kept only as an action |
| Salary / allowances | pulse, Current contract | **Contracts / Payroll / Payslips tabs** only |
| Leave workflow (HR) | pulse | **Employment card** |
| Recent activity / timeline | Overview Timeline | **History tab** |
| Latest payslip | Needs attention | **Payslips tab** |
| Need help? / announcements | My Profile body | **dashboard**, Help & requests |
| Preferred name, DOB · age, personal email, address | Basic information / Address cards | **Personal** |
| Emergency contact | its own card (3 "Not provided" boxes when empty) | **Emergency contact** (one line when empty) |
| NIS / BIR / ID | Identity card, in full | **Identity & statutory**, masked + audited Reveal |
| Missing values | up to 9 "Not provided" boxes | **one MissingDetails line** |

### Contract

| Fact | Before | Single home now |
|---|---|---|
| Contract number | band eyebrow, breadcrumb | **rail** (breadcrumb is navigation) |
| Job title / position | band title, body "Position" | **band title** |
| Employee | band subtitle (+ #), rail card | band subtitle (name); **rail** (photo, #) |
| Start / end / probation end | rail, body | **rail** (+ `SpanBar` in the Contract card) |
| Time remaining / probation left | body | **rail** |
| Base salary | rail, body | **rail · Pay** |
| Monthly / annual gross | rail, Compensation summary | **rail · Pay** |
| Monthly allowances total | Compensation summary | **rail · Pay**; line items in **Allowances** |
| Signed / collected | rail, body, chip | chip = collected state; **rail** = dates |
| Status, type, probation status | chips | **chips** |

### Asset

| Fact | Before | Single home now |
|---|---|---|
| Asset number | band eyebrow, rail | **rail** |
| Tag, serial | rail, Identification card | **rail** (with Copy) |
| Type, category | band subtitle, Identification card | **band subtitle** |
| Custodian | band subtitle, rail, Custody card, lifecycle tile | **rail · Custodian** |
| Since / days held / loan due | rail, Custody card, Procurement, lifecycle tiles | **rail · Custodian** |
| Warranty | rail, Procurement | **rail** |
| Purchase date / cost | rail, Procurement | **rail** |
| Location | rail, Procurement | **rail** (custodian names an office) |
| Brand, model, device, received, supplier | Identification / Procurement | **Details card** |
| Status, condition | chips | **chips** |

### Pay run

| Fact | Before | Single home now |
|---|---|---|
| Period name | band title, rail Period | **band title** |
| Period dates | band chip, rail Period | **band subtitle** |
| Run number | band eyebrow, breadcrumb | **rail** (breadcrumb is navigation) |
| Status | band chip, Status tile | **band chip** |
| People | band subtitle, rail | **rail** |
| Gross / deductions / net | rail, tiles | **rail · Totals** |
| PAYE / NIS / health | tiles | **Withholdings card** |
| Created / approved / posted dates | rail | **rail** ("by whom" stays as one line in the body) |

### Leave request

| Fact | Before | Single home now |
|---|---|---|
| Employee | header title, summary link, request meta | **rail · Employee** |
| Leave type | header description, summary | **band title** (code · category in Request card) |
| Dates | header description, summary | **band subtitle** |
| Working days | header description, summary | **rail** |
| Status | header badge, What's next badge | **band chip** |
| Request # / employee # / contract # | header code, meta line | request # **rail**, employee # **rail · Employee**, contract **Request card** |
| Entitlement / remaining / rolled over | summary, approver panel | **rail · Balance** |
| Supporting docs status | summary, approver panel, docs disclosure | **Request card** (detail in the documents disclosure) |
| Who's Out link | header button, approver panel | **band action** |
| Reason / comment | Request notes disclosure | **Request card** |

## Constraints checked

- **Tokens only**: token lint passes (no raw palette classes added).
- **Light only**, **reduced motion**: no dark variants; the leave disclosure
  chevron and rail toggle have no transition under reduced motion.
- **Field access and masking**: no query widened. Pay left the Overview, so a
  directory-only viewer sees less, never more. Identity values are now masked
  for everyone and revealed with an audit.
- **Board members**: no new HR sections (no History tab, no emergency-contact
  nag, Employment card only when a contract exists).
- **No migration**. No existing row is changed by the app code in this round
  (the reveal only inserts audit events).
- **Print documents** (payslip, paysheet, contract, job description, labels,
  reports) are separate routes outside the record shell and were not edited.

## Verification (2 Dec 2026)

| Check | Result |
|---|---|
| Typecheck (`tsc --noEmit`) | clean |
| Lint (`eslint app src components`) | **0 errors** (44 warnings, none in files added or changed by this round) |
| Unit tests (`vitest run`) | **282 files, 1,811 tests passed**, including the new `detail.test.ts`, `read-only-boxes.test.ts`, `employee-overview-facts.test.ts`, `redact-identity-display.test.ts` and the updated tab tests |
| Production build | `safe-build.sh -- -q -t turhc-connect-app:record-v4 .` ok (166 s, and 183 s for the final commit) |
| Staging E2E (`deploy/staging/run-e2e.sh --baseline` equivalent, fresh anonymised copy, image `turhc-connect-app:record-v4`) | **38 passed, 2 skipped** (1.1 min), on both commits of this branch (`a6e4f2b` and `63fff2a`). Staging was left running this image. |

## What's left

- **Request a change** (self-service) is still the disabled "Coming soon"
  button; the missing-details line points employees to Help & requests
  instead. When change requests exist, wire both to it.
- **Other tabs' bodies** (Employee file, Contracts list, Assets list, Job
  description, Appraisals, Payroll setup) keep their own layouts; they got
  the calm section heading, not a DetailList rewrite. Same for the contract
  lifecycle / version panels and the pay run close checklist.
- **Help-desk ticket** gets the calm card through `SectionCard`; its file was
  not edited because the help-desk session is changing it for v0.12.2. After
  that merges, switch it to `CalmCard` / `DetailList` and drop the
  deprecated `SectionCard`.
- **Leave balance in the leave rail** only shows when the balance is scoped
  to a contract year (otherwise the approver panel shows "Available now").
- **Missing details rules** count preferred name (as the mock-up does);
  confirm with the owner whether that should be optional.
- **Owner review** of the sheets, then release as v0.13.0 after v0.12.2.
