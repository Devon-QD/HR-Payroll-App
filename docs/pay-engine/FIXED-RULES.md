# Pay rules still fixed in code

The owner decided on 2026-12-15 that every pay rule should be a dated setting they can change, with choices and add, edit and delete. None waits for the accountant. The T&T defaults are starting choices you can change, not confirmed law.

This list comes from a code sweep on 2026-12-15, after v0.140.0. Strike items through as they become settings.

## Made settings

**v0.141.0**
- Daily overtime counting towards the weekly limit: a switch on the overtime rules.
- The hourly rate for a monthly salary, on Pay rules. The choices are ×12÷52÷weekly hours, a fixed number of hours a month, or working days × hours a day.
- Paid leave for hourly-paid staff, on Pay rules. The choices are a normal day, or an average day over the last N weeks.
- "Pays overtime", per contract (daily and hourly pay).
- "Not checked against the minimum wage", per person, with a reason.

**v0.143.0**
- Part months: by calendar days, working days or a 30-day month.
- Unpaid leave from a salary: by calendar days, working days, or hours at the hourly rate. Also whether allowances are reduced too.

**v0.145.0**
- PAYE taken too much this year: don't refund in payroll (as before), or refund in payroll as a minus PAYE line.
- The travelling allowance dispensation limit a month (default TT$1,500).

**v0.147.0** (on the dated Gratuity policy, where the other gratuity rules live)
- Count allowances marked "Counts towards gratuity" (each contract allowance now has the tick box), or base salary only (as before).
- A part month counts as a whole month (as before), or by its days.

**v0.149.0** (on each leave type)
- Pay out unused leave when the contract ends: paid on the last payslip for leave that would otherwise be lost, at the Pay rules' hourly rate × the contract's hours in a day.

**v0.151.0** (Pay rules)
- Limit on deductions: none (as before), a share of pay after PAYE, NIS and Health Surcharge, or a take-home amount always left. Loans, recurring and one-off deductions are taken in order within it; loan balances go down by what was taken.

**v0.158.0**
- Pay while on leave, per leave type: full pay (as before), or up to three steps (days at a %, then a % after), counted for each leave or over the leave year. The part not paid comes off like unpaid leave.
- Deductions by group (Settings → Statutory rates): which of NIS, Health Surcharge and PAYE a new payroll profile takes, per group; Board members take PAYE only by default. Each person's own switches stay on their payroll profile.

**v0.160.0** (Pay rules)
- Severance on retrenchment: service needed (12 months), up to three rates by year of service (weeks a year, or a share of a month for monthly pay; the Act's 2 weeks / ½ month for years 1–4 and 3 weeks / ¾ month from year 5), part years pro rata or whole years, an optional cap in weeks, and taxed like pay or not. Paid on the payslip with the last working day of an exit recorded for Redundancy; service counts from the hire date.

**v0.162.0** (Pay rules)
- Back pay: taxed when paid (default, owner's choice 2026-12-16), as Back pay lines on the next regular payslip with PAYE, NIS and Health Surcharge worked out in that month and year; or taxed for the month it is for, on a correction run that works that month out again (the earlier behaviour). Under taxed when paid, NIS on back pay goes with the month paid, not the weeks it is for.

**v0.164.0** (Overtime rules, per dated version)
- The day the overtime week starts (Monday, as before, or any day).
- The steps hours are counted in: quarter hours (as before), half hours, tenths or hundredths of an hour. Time sheets and hours uploads are checked against it.

**v0.165.0** (release A, tax and NIS: Pay rules, and each leave type)
- Unpaid leave and leave at reduced pay: before tax (default, owner's choice 2026-12-17), as a minus line under earnings so PAYE, NIS class and Health Surcharge are on what is paid; or after tax, as a deduction (the earlier behaviour). Found while building this release: until v0.164.0 it was always after tax.
- PAYE for someone hired during the tax year: count only the months they work here (as before), or like everyone else.
- Tax on a one-off bonus (a Bonus line on a pay run): like the rest of the month's pay (as before, × 12), or count the bonus once: the year's tax with it, less the year's tax without it, in the month it is paid. The year is what was paid so far, this month, and usual pay for the months left; earlier months with nothing on record count at usual pay. Commission, overtime, back pay and leave paid out are still taxed as the month's pay. The Payroll Calculator does not use this choice yet.
- NIS in the PAYE estimate before any NIS has been paid this year (tax-year and cumulative PAYE): the weekly NIS × 52 (as before), or × the Mondays employed this year.
- Which weeks count for NIS and Health Surcharge: Mondays employed (as before), or any day employed (a week belongs to the period its Monday is in, and a week split between two contracts counts once).
- What pay picks the NIS class: the period's pay (as before), or pay per NIS week (× 52 ÷ 12) against the same bands.
- The NIS benefit (sickness, maternity) taken off pay: a switch on each leave type; payroll records what NIS paid for each leave on the person's Pay page (edit and delete until taken off); it comes off the next regular payslip after the leave ends, once, before or after tax as unpaid leave is.

**v0.166.0** (release B, gratuity and leave: the dated Gratuity policy, each leave type, and Leave year)
- Gratuity from posted payslips: unpaid leave and leave at reduced pay lower the earnings counted, or don't (as before). The NIS benefit taken off is not counted as unpaid leave.
- Gratuity years of service: rounded to 2 decimals (as before), exact, or whole years completed.
- Gratuity for a contract that ends early: whole months plus the part of the last month by its days (as before), whole months only, or the part month counted as whole.
- A weekend between two days of leave, per leave type: charged only for sick leave (as before), always charged, or never charged. Leave requests, the request preview and pay all use it.
- A part leave year, when pro-rated: a part month counts as whole (as before), or by its days. Also used for a fixed-term contract's leave and the contract form's preview.
- Months of service for entitlement rules that step up with service: completed months (as before), or a month that has started counts.

**v0.167.0** (release C, dates and housekeeping: Pay rules, and Settings → Security switches)
- Filing due dates, on Pay rules: NIS, PAYE and Health Surcharge by a day of the next month (15th, as before), and TD4s by a day of the next year (28 February, as before). The NIS return, the TD4 return and Home's reminders all use them.
- A long day, on Pay rules: a time sheet day over this many hours asks to be confirmed (16, as before). Time sheets and hours uploads use it.
- Gratuity reminders, on Pay rules: the days before a contract ends that payroll and HR are reminded (30, 60 and 90, as before), up to six.
- Keep posted payroll, on Security switches: a number of years after the month a run pays, during which a posted pay run can't be deleted, even while deleting is on. Blank: no limit (as before).
- December pay date (owner's choice 2026-12-17: warn only): pay counts in the tax year of the month it is for. Bank files are dated the period's last day, so December pay is dated 31 December. If a bank file's date falls in another year, payment checks and the bank file warn.

## Still fixed: pay amounts

**Base pay and part months**
- Unpaid leave is never deducted from daily or hourly pay. That is fine, because they're paid only for hours; record it as a statement, not a setting.
- Frequency to monthly conversions: weekly ×52÷12, fortnightly ×26÷12 (`payslip-preview.ts`, `payslip-contract-periods.ts`). These go with weekly and fortnightly runs (step 5b).
- Rounding is half away from zero, to the cent (`money.ts`). It could be a setting, but that is low value.

**PAYE**
- Projection constants (×12, months elapsed from the period end month). These are part of the PAYE method; offer them with the weekly PAYE method (step 5b).
- ~~A mid-year hire is forced onto the tax-year projection method~~ (v0.165.0).
- ~~NIS is estimated as weekly ×52 when none has been paid yet~~ (v0.165.0, tax-year and cumulative PAYE). Standard monthly PAYE still counts weekly × 52, the counterpart of its × 12; it goes with step 5b.

**NIS**
- ~~Contribution weeks are the Mondays covered~~ (v0.165.0).
- ~~The NIS class comes from the period's actual earnings, including pro-rated months~~ (v0.165.0).

**Gratuity**
- ~~Unpaid leave doesn't reduce the gratuity base~~ (v0.166.0).
- ~~Years are rounded to 2 decimals~~ (v0.166.0).
- When the policy's days-per-year fields are blank, it is 15 days a year on a 26-day month. Both are editable on the policy; the form now shows these values when blank (v0.166.0).
- The backup policy, used only for contracts that end before the earliest dated policy, is 20% of term, taxed in bands. Not a setting: add a dated policy from an earlier date instead. Its warning now says so (v0.166.0).
- ~~An early exit counts whole months plus a fraction of the last month~~ (v0.166.0).

**Leave** (it affects pay indirectly)
- Accrual per period is annual ÷ 24 or ÷ 12 when no amount is set. Not a setting: accrual posts twice a month (÷ 24) or monthly (÷ 12), and the entitlement rule already takes an amount per period.
- ~~A part leave year counts part months as whole months~~ (v0.166.0).
- Working days are Monday to Friday; public holidays are never charged. ~~Sick leave charges a weekend between two leave days~~ (v0.166.0, per leave type).
- ~~Service months count only completed months~~ (v0.166.0).

## Not built yet (build as settings from the start)
- Weekly and fortnightly PAYE (step 5b).
- ~~Payroll record retention in years (step 10)~~ (v0.167.0).
- Pay date: December pay counts in the December tax year. Kept as a rule (owner's choice 2026-12-17); v0.167.0 warns if a bank file is dated in another year. A choice where the tax year follows the date paid would touch TD4, year-to-date PAYE and reports; not planned.

## Fixed, with no pay effect (lower priority)
- Probation presets of 1, 3 or 6 months, with a warning 30 days before. Not done in v0.167.0: the 30 days is written separately in about 22 files (Home, People, contracts, reports, where the same status also serves contract expiry), so it needs to become one shared value first.
- ~~Filing due dates: the 15th of the next month, and TD4 by 28 February~~ (v0.167.0).
- ~~A day over 16 hours is a long day~~ (v0.167.0).
- ~~Gratuity reminders at 30, 60 and 90 days~~ (v0.167.0).
