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

## Still fixed: pay amounts

**Base pay and part months**
- Part months are pro-rated by calendar days worked ÷ calendar days in the period (`payroll-period-adjustments.ts`). Choices to offer: calendar days, working days, or a 30-day month.
- The unpaid leave deduction is base ÷ calendar days × calendar days of leave (`get-employee-payslip-preview.ts`). It includes weekends and holidays, which disagrees with leave counting (Monday to Friday).
  - Choices to offer: calendar days, working days, or the hourly rate × hours.
  - Also choose whether allowances are reduced.
- Unpaid leave is never deducted from daily or hourly pay. That is fine, because they're paid only for hours; record it as a statement, not a setting.
- Frequency to monthly conversions: weekly ×52÷12, fortnightly ×26÷12 (`payslip-preview.ts`, `payslip-contract-periods.ts`). These go with weekly and fortnightly runs (step 5b).
- Rounding is half away from zero, to the cent (`money.ts`). It could be a setting, but that is low value.
- Hours are counted in quarter hours, and the overtime week runs Monday to Sunday (`time-sheet-rules.ts`, `overtime-engine.ts`). Offer the time unit and the week start day.

**PAYE**
- Overpaid PAYE is not refunded through payroll, so a period's PAYE floors at 0. Offer a switch.
- Projection constants (×12, months elapsed from the period end month). These are part of the PAYE method; offer them with the weekly PAYE method (step 5b).
- A mid-year hire is forced onto the tax-year projection method (`tax-year-period-paye.ts`).
- NIS is estimated as weekly ×52 when none has been paid yet.
- The travelling allowance dispensation ceiling is fixed at TT$1,500 a month (`allowance-classification.ts`). An override exists, but nothing passes it.

**NIS**
- Contribution weeks are the Mondays covered (`contribution-weeks.ts`).
- The NIS class comes from the period's actual earnings, including pro-rated months.

**Gratuity** (the policy is in the database; these parts are not)
- Gratuity is on base salary only. Allowances flagged `includedInGratuity` are ignored, and unpaid leave doesn't reduce the base.
- A part month counts as a whole month. Years are rounded to 2 decimals.
- When the policy's days-per-year formula is blank, it is 15 days a year on a 26-day month.
- When the fallback policy is missing, it is 20% of term, taxed in bands.
- An early exit counts whole months plus a fraction of the last month.

**Leave** (it affects pay indirectly)
- Accrual per period is annual ÷ 24 or ÷ 12 when no amount is set.
- A part leave year counts part months as whole months.
- Working days are Monday to Friday. Sick leave charges a weekend between two leave days.
- Service months count only completed months.
- Unused leave is lost when a contract ends, with no payout. Offer the choice to pay it out.

## Not built yet (build as settings from the start)
- Weekly and fortnightly PAYE (step 5b).
- Back pay: taxed in the month paid or spread back, and which weeks the NIS goes to (step 8).
- Severance under the Retrenchment and Severance Benefits Act: weeks per year of service, bands, minimum service, cap and tax treatment (step 11).
- Maternity and sick pay per leave type: full, half or none, how many days, and the NIS benefit offset (step 11).
- NIS on Board fees: a switch.
- Payroll record retention in years (step 10).
- A cap on deductions as a share of net pay. Today deductions are taken in full, and a negative net is only checked at bank export.
- Pay date: December pay is always in the December tax year.

## Fixed, with no pay effect (lower priority)
- Probation presets of 1, 3 or 6 months, with a warning 30 days before.
- Filing due dates: the 15th of the next month, and TD4 by 28 February.
- A day over 16 hours is a long day.
- Gratuity reminders at 30, 60 and 90 days.
