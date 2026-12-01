# Phase B visual refresh — round 3: record page v2

Built from the approved mock-up (`docs/hr-rebuild/mockups/index.html`, screens
`record2` and `record2-phone`). These screenshots were taken on 1 Dec 2026 with
Playwright 1.65.1 (Chromium).

The data is a throwaway Postgres (`prisma/seed.ts` plus fictional people, one
contract, one asset and one draft pay run). No staging or production data was
used.

Each sheet compares two builds:

- **Before**: `release/v0.10.1` (dc91e29).
- **After**: this branch.

Every sheet shows both builds in **Trust Blue** and **Modern Emerald**.
Desktop shots are 1440×1300, scaled to 75%. Phone shots are 390×1500 at 100%.

| Sheet | Route |
|---|---|
| 01 employee profile | `/people/employees/[id]`, opened from the People list (shows the pager) |
| 02 My Profile | `/me`, signed in as an employee-only account |
| 03 contract | `/people/employees/[id]/contracts/[contractId]` |
| 04 asset | `/assets/[id]` |
| 05 pay run | `/payroll/runs/[id]` |

## What changed

### Shared components (`src/components/record/`)

They are built once and used on every record page. All colours come from
tokens. The band text uses `--primary-foreground`.

- **`RecordShell`**
  - The band on top.
  - Under it, a 240px sticky summary rail beside the main column.
  - Below 1024px the rail becomes a "Summary" card. It starts folded on phones
    and tablets.
- **`RecordBand`**
  - Theme gradient and a 38px title (24px on phones).
  - A subtitle and status chips.
  - Pill actions on the right. Existing `Button` and `⋮` menus restyle
    themselves, so no page action was rewritten.
  - "N of M · ‹ Previous | Next ›", taken from the list context that
    DataTable keeps. It is hidden when there is no list. While it shows, the
    header pager hides.
- **`RecordBandTabs`**
  - Route-based tabs inside the band. The active tab takes the canvas colour.
  - On phones the tabs scroll sideways.
  - Secondary tabs go into a "More" menu.
- **`RecordPhoto`**
  - A 208px rounded photo that hangs below the band. On phones it is 96px and
    centred.
  - Without a photo it shows initials on the theme tint.
- **Rail pieces**: `RecordSummaryRail`, `RailGroup`, `RailLine`, `RailStat`,
  `RailMeter`, `RailPerson`.
- **Main-column pieces**: `SectionCard`, `RecordSectionHead`, `FieldGrid` and
  `Field`.
  - Cards have icon tiles, 18px card headings and 22px section headings.
  - The read-view field grid has 4 columns on wide screens, 3 on tablets and
    2 on phones.

### Pages

- **Employee profile, all tabs**: Overview, Contracts, Employee file, Assets,
  Job description, Appraisals, Hire/exit and Payroll.
  - The band carries the photo, chips and tabs.
  - The rail shows:
    - contact details and local time;
    - job, department and employee #;
    - hire date with tenure ("6 yrs 10 mths");
    - a manager card;
    - the vacation balance with a meter.
  - The Overview read view is now cards: Basic information, Address, Emergency
    contact, and Identity & statutory. The fields and their visibility are the
    same as before.
  - "Edit profile" appears for `people.manage`, but not on board members.
  - The Payroll tab shows the band without the rail, because it is a wide form.
    Its own heading becomes "Payroll setup", with the Save action.
- **My Profile**: the same band and rail.
  - It adds a disabled **Request a change** button with a "Coming soon"
    tooltip.
  - The tabs are the existing My Profile tabs.
- **Contract detail**
  - Band: job title, contract number, employee, and chips for status, type,
    collection and probation.
  - Rail: the employee card (with photo), dates, pay (base, monthly and annual
    gross) and paperwork.
  - The sections are cards.
- **Asset record**
  - Band: product name and asset number. The section tabs are now in the band.
  - Rail: custodian, identification with a copy button, warranty, purchase and
    location.
  - The property groups are cards with soft value boxes.
- **Pay run**
  - Band: period, run number, status, the period dates and the tabs. The
    actions are still portalled into the band.
  - The Overview rail shows totals (gross, deductions, net, people) and dates
    (created, approved, posted).
  - The 7 tiles now wrap to 4 per row beside the rail.
  - The Period/Created/Posted tiles were removed because the rail shows the
    same dates. "Created by / Posted by" stays as a line on the Overview.

### Profile photo (new, additive)

- **Who can change it**
  - HR with `people.manage`, for anyone except board members.
  - The employee, for their own photo, but only when the
    `people.self_service_profile_photo` setting is `true`. The default is
    `false`. It can be changed under Administration → Settings.
- **Upload**
  - Accepts JPEG, PNG or WebP, up to 15 MB.
  - The browser crops it to a square (drag or arrow keys, zoom slider) and
    sends a 512×512 JPEG.
  - The server accepts only these image types, only files of 2 MB or less, and
    only when the file's leading bytes match its stated type.
- **Storage**: files go through the existing stored-file system under
  `uploads/profile-photo/<org>/<employee>/`.
  - A replaced photo becomes a new `StoredFile` whose `replacesFileId` points
    to the previous one.
  - Removing a photo deletes only the link row. The image file is kept.
- **Audit**: every upload, replace and remove writes an audit event
  (`EMPLOYEE_PHOTO_UPLOADED`, `_REPLACED` or `_REMOVED`).
- **Viewing**: `GET /people/employees/[id]/photo?v=<file id>` serves the photo
  only to the person or to People viewers (`people.directory.view` or
  `people.manage`). Anyone else gets a 404. The response is cached privately
  per version.
- **Where it shows**: the record band, the sidebar user card, People list
  avatars and the rail person cards.

### Migration proof

`prisma/migrations/20261202090000_employee_profile_photos`:

- creates **one new table**, `hr.employee_profile_photos`;
- inserts **one setting row per organisation** (`ON CONFLICT DO NOTHING`).

No existing table is altered. The back-relations in `schema.prisma` are
virtual, and `prisma migrate diff` against the migrated database reports an
empty migration.

The row-fingerprint check uses `scripts/record-v2/row-fingerprint.sh`, copied
from the workflow branch. It records every table except the new one: one line
per row, holding the table, the row id and an md5 of the whole row. The
fingerprint was taken on the seeded database before and after
`prisma migrate deploy`:

```
$ scripts/record-v2/row-fingerprint-diff.sh before.txt after.txt
inserted  core.domain_settings                                    1
existing rows checked: 420; changed or deleted: 0
```

### Field access

The employee profile has no masked fields today; the only masking is on
payroll bank details. That masking is unchanged, and so is the payroll form
that holds it.

The rail shows only fields the page already showed: phone, work email,
position, department, number, hire date and manager. The vacation balance
shows only for:

- the person;
- `people.manage`;
- `leave.manage`;
- `leave.approve`.

## Checks

- **vitest**: all files pass, including the token lint. New tests:
  - `tenure.test.ts`;
  - `profile-photo.test.ts`, covering the photo rules (HR, board members, the
    setting on and off, other people, view access).
- **eslint**: 0 errors. The warnings are the same 42 as before.
- **tsc**: clean.
- **Browser checks** at 1440 and 390px on all five pages, for both an HR
  admin and an employee-only account.
  - No page has horizontal scroll at 390px.
  - Upload, replace and remove were tested in the browser. Photos then showed
    on the record, in the People list and in the sidebar.
  - With the setting off, the employee had no photo button. With it on, the
    button appeared.
  - Another employee's photo URL returned 404.
- **Print**: eight print routes were compared before and after:
  - pay run;
  - paysheet;
  - employee file;
  - job description;
  - asset label;
  - asset register;
  - leave balances;
  - payroll readiness.

  They are pixel-identical except the "Generated …" minute.
- **Contrast**: on all six palettes, the band text is at least 4.9:1. Chips and
  translucent buttons are at least 5.9:1, because their fill is darker than the
  band.
- **E2E**: the specs were run against the local build, not staging. Shared
  staging was not redeployed.
  - Passed: pay runs, payments and ACH; reports; employee self-service (both
    tests).
  - Failed for data reasons: the people-directory check expects
    `@staging.invalid` emails, and the NIS check expects 2026/2027 schedules.
    The throwaway database has neither.
  - `e2e/smoke.spec.ts` fails as it does on v0.10.1:
    `getByLabel(/password/)` also matches the "Show password" button.
  - **A real staging E2E run needs this branch deployed to staging.**

## Not done yet / still short of the mock-up

- **Leave request record**: deliberately skipped. It gets this frame after the
  workflow branch is merged.
- **Location**: employees have no location field, so the rail shows local time
  in the organisation's time zone but no office line.
- **"Request a change"**: a placeholder only. The mock-up's "1 pending change"
  strip and "Edit section" buttons need the change-request feature.
- **Masked fields**: the mock-up masks date of birth and NIS with an audited
  Reveal. That is not built, because the app doesn't mask these fields today.
  It would be a separate field-access change.
- **Rail manager card**: shows initials, not the manager's photo, and is not a
  link (the supervisor summary has no employee id).
- **Live People search**: results still show initials only. The browse table
  shows photos.
- **Pay run tabs**: Paysheet, Payslips, Payments and ACH have the band but no
  rail, because they are wide tables.
- **Header breadcrumbs**: deep record paths (the contract page) still truncate
  hard at 1440px.
