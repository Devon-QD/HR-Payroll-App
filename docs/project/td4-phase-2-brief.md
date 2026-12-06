# EdgeConnect — TD4 phase 2 brief

**Goal.** By **28 February 2027** the organisation files correct 2026 TD4s with the IRD and gives every employee their certificate in EdgeConnect, and an HR or Finance officer can explain any figure on it by clicking it.

**Who it's for.** One organisation, about 20 people, monthly payroll, Trinidad and Tobago. Build for that. No legal-entity selector, no background job queue, no separate "advanced mode"; plain screens where any figure expands to show what's behind it.

## 1. What already exists (extend it, don't rebuild it)

Shipped in v0.53.0. Read these first; there must still be one TD4 engine when you finish.

| Piece | Where |
|---|---|
| TD4 rules: 27 IRD fields, Income/Pension/Severance types, BIR/PAYE/NIS checks, e-Tax and mail-merge builders, "things to fix" | `src/modules/payroll/lib/td4.ts` (+ `td4.test.ts`) |
| Annual return data (posted payslips by payroll period year) | `src/modules/payroll/data/get-td4-annual-return.ts` |
| Reports → TD4 annual return, e-Tax file, mail-merge file, print view | `app/reports/payroll/td4/` |
| Year-end payroll report | `app/reports/payroll/year-end/` |
| Employer filing details (BIR, PAYE account, NIS number, address) | Payroll → Settings → Employer filing details |
| Opening year-to-date balances (gross, taxable, PAYE, NIS, Health Surcharge; verified flag) | `EmployeeOpeningYtdBalance`, `manage-opening-ytd.ts`, `employee-opening-ytd-form.tsx` |
| Effective-dated statutory settings, overrides, remittance ledger | `statutory-*.ts`, `manage-statutory-overrides.ts` |
| Audit log, approvals (workflow requests), roles and permissions, employee self-service (My Profile), stored files | existing modules |

## 2. Known gaps (confirmed in the code, December 2026)

1. **Partial-year employees.** EdgeConnect payroll starts in August 2026 (7 pay runs, Aug–Nov). Most staff are new to the organisation: pay from a **previous employer** is that employer's TD4, not ours, so a TD4 covering only what we paid is correct for them. But weeks employed is worked out from the **hire date**, and 18 of 19 paid people have a hire date before their first EdgeConnect payslip (e.g. hired March, first paid September). Their TD4 would claim weeks we didn't pay. Where the organisation **did** pay someone before EdgeConnect, that pay must come in as an opening balance; there are none today, and the TD4 doesn't read them.
2. **Travel allowance is found by the word "travel" in the line name.** Classification should come from the pay item's setup, not its label.
3. **Always "Income".** Pension and Severance certificates are never produced; Previous-year income, Savings plan, Travel dispensation and employee pension contributions are always blank.
4. **Weeks employed** comes from hire and leaving dates only (unpaid leave isn't considered); check against the IRD rule.
5. **Year is by payroll period, not date paid.** Confirm which the IRD wants (income is normally reported in the year it was paid) and handle a period whose pay date falls in the next year.
6. **No certificate records.** Nothing stores a TD4 once produced: no approval, no "issued", no amendment history, no way for an employee to see theirs.
7. **No drill-down.** You can't click a figure and see the payslips behind it.
8. **No submission record.** Nothing records when the e-Tax file was uploaded or the IRD's acknowledgement.

## 3. Phases (in deadline order)

Each phase is its own release: staging first, full staging suite, then production only on the owner's "Yes, release it".

### Phase A — 2026 figures are right (before 31 December 2026)
- **Partial years are normal.** Each employee's TD4 covers only what this organisation paid them in the year. Pay from a previous employer is never entered and never asked for.
- Per employee per year, a **"paid by us from"** date: defaults to the first EdgeConnect payslip's period start, or the hire date if an opening balance is entered. Weeks employed counts from that date to the leaving date or year end, and Health Surcharge weeks can't exceed it.
- "Things to fix" asks once per employee whose hire date is before their first EdgeConnect payslip: *"Did we pay this person before [first month]?"* No (they were new, or unpaid): confirm, and the TD4 covers EdgeConnect pay only. Yes: enter an opening balance. The answer is stored and audited, never guessed.
- Include **verified** opening YTD balances in the TD4, with an import from a spreadsheet (one row per employee) as well as the existing form. Unverified balances block filing and are listed in "things to fix".
- Never count a month twice: if an opening balance's as-of date overlaps a posted EdgeConnect payslip, flag it.
- Pay item setup gains a **TD4 field** choice (remuneration, taxable allowance, travel allowance, previous-year income, non-taxed allowance, employee pension, not reported). Default from today's behaviour so existing figures don't change until someone edits them. The TD4 stops reading line names.
- "Things to fix" also lists pay items with no TD4 field, employees paid in the year with no opening balance where one is needed, and totals that don't match the year-end payroll report.
- Settle the date-paid question (gap 5) and the weeks rule (gap 4) against the IRD guide; record the source and date checked in `docs/business-domain/PAYROLL-STATUTORY-VALIDATION.md`.

### Phase B — Explain every figure (early January 2027)
- On the TD4 return, click an employee, then click any figure: the months and payslips behind it, opening balance shown as its own line, anything left out (reimbursements, unposted runs) and why, in plain words. Each line opens the payslip.
- A month-by-month table per employee (earnings, allowances, NIS, PAYE, Health Surcharge, opening balance row, totals) that ties to the year-end payroll report.

### Phase C — Certificates with a lifecycle (mid January 2027)
- Store a certificate per employee per year: Draft → Approved → Issued → Superseded. Figures are frozen when approved (a snapshot, in cents), so the PDF, the screen and the e-Tax file can never disagree.
- Approval through the existing approvals, not a new system. Record who prepared, approved and issued.
- Issued certificates appear under **My Profile → Documents (or Pay)** for the employee, by year, PDF download. Drafts are never visible to employees. **No email**: email isn't set up yet.
- Employer filing record: date the e-Tax file was uploaded, IRD acknowledgement reference, status. Separate from certificate status.
- Pension and Severance certificate types when a payment is marked as such.

### Phase D — Corrections (after filing, by March 2027)
- Amend an issued certificate: reason, recalculated figures, before/after differences, approval, new version; the original is kept and marked superseded. Flag whether an amended IRD return is needed.
- Employee can report a discrepancy from their certificate (goes to the HR desk).

## 4. Proof it's right

Before Phase A ships, agree with the owner's accountant on **five worked examples** with expected TD4 figures (entered as fixtures, worked out independently, not copied from the code):
1. New joiner who worked elsewhere before (hired March, first paid September; TD4 covers September–December only, weeks to match).
2. Employee we paid before EdgeConnect (opening balance plus EdgeConnect months).
3. Leaver during 2026.
4. Class Z person (employer-only NIS).
5. Someone paid 2025 back pay in 2026 (previous-year income).

Tests show the TD4 screen, the PDF, the e-Tax file and the year-end report all give the same numbers for these five. Add a staging spec for each phase.

## 5. House rules (unchanged)

- Database changes only add. Never change or delete hand-entered data; repairs need the owner's say-so.
- No BIR, NIS or pay amounts in logs, test output or chat. Count-only checks in production.
- Builds only through the host guard; stop idle staging first.
- Staging never sends email or payments; email isn't available in production either.
- Follow the IRD's own pages for anything statutory (annual return guide, supplementary file spec, TD4 printing guide). Where they're unclear, write the question in `docs/hr-rebuild/OPEN-QUESTIONS.md`, take the safer option, and tell the owner. Don't block on it.
- Money in whole cents; the e-Tax file's rounding (cents or dollars) is applied only when the file is written.
- Next.js 16: read `node_modules/next/dist/docs/` before writing routes or pages.

## 6. Out of scope

Automatic filing with the IRD, multiple employers, TD1 declaration capture (TD4 field 1 stays blank unless the owner decides otherwise), dashboards beyond the summary on the TD4 page.
