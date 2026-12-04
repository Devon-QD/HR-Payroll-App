# Draft for the next release — Add a person without an email

> Draft. Not released. Fold into the next version's notes (v0.47.0 or later, depending on what ships first).

| | |
|---|---|
| Branch | `claude/person-without-email` (from v0.46.0) |
| Migrations | **None.** `hr.employees.personalEmail` and `workEmail` were already optional. No data is changed. |
| Server setup | None. |
| Verified | Typecheck ✓ · unit tests 2,248 ✓ (new: `grant-employee-sign-in.test.ts`, 10 tests) · lint ✓ (0 errors) · guarded image build ✓ (`turhc-connect-app:no-email-staging`) · staging: `staging-no-email-person` 4/4 ✓, plus `staging-drafts` and `staging-critical` ✓; `GRANT_SIGN_IN` audit row checked |

## What's in it

**HR can add a person who has no email address, and add the email later** (owner request, 4 Dec 2026)
- **New person**: Personal email is now optional.
  - With an email: same as before. They get a sign-in, and an invite to choose a password.
  - Without one: the person is created with **no sign-in**. Their record, contracts, leave, payroll and payslips all work as normal.
- **"No sign-in yet"**: HR sees this as a note on the person's record and in the People directory (a "No sign-in" tag). Other viewers don't see it.
- **Self-service doesn't apply** to someone without a sign-in (My Profile, requesting their own leave, acknowledging things). HR acts for them, for example with "Request leave for this person".
- **Adding the email later**: open the person → Edit → enter their personal email → Save. This:
  - checks the email isn't already used by another account, and refuses it with a message on the field if it is;
  - creates their sign-in the same way as for a new hire: self-service access, plus any roles that come with their position;
  - sends the invite to choose a password;
  - records "Created a sign-in for …" in the audit log.
- **First sign-in when email isn't set up** (production has no email server yet): the record shows "Sign-in created: waiting for their first sign-in" and explains what to do:
  1. An administrator opens Administration → Access (the note links to the person's account).
  2. They enter a temporary password under "Reset password", with "Require password change on next login" ticked.
  3. They give it to the person, who signs in with their email and chooses their own password.
  
  When email is set up, the note says an invite was emailed, and "Resend set-up link" sends a new one. The note goes away after their first sign-in.
- **Board members**: unchanged. They never get a sign-in, with or without an email.

**Unchanged**
- **Existing people and accounts.** Nobody's email or sign-in is changed by this release.
- **Removing the email** from someone who already has a sign-in is still refused, because it's their sign-in name.
- **Payslip emails** go to the work email, then the personal email. With neither, the payslip is released in the app and the email is marked skipped, as for Board members today.

## Known limits

- **Things only the person can do** wait until they have a sign-in: acknowledging an asset receipt, signing a policy or letter, replying to a case.
- **Someone without a sign-in who holds an approver seat.** Approval routing skips them, as it does today for any seat holder without an account. Requests go to the next person up the reporting line, or to the HR pool (`leave.manage`). Give approvers an email.

## For developers

- `src/modules/hr/lib/employee-sign-in.ts`: `planEmployeeSignIn` (board / no-email / has-account / create) and `lacksSignIn`. These are the rules.
- `src/modules/hr/services/grant-employee-sign-in.ts`: `grantEmployeeSignInIfEmailAdded(employeeId, tx)` runs inside the edit transaction and calls `provisionEmployeeUser`, which already refuses an email in use and never adopts an existing account. After the commit, `updateEmployee` runs `syncHireAccessRoles` and `sendAccountLinkEmail`, the same as `createEmployee`.
- `src/modules/hr/components/employee-sign-in-notice.tsx`: the HR-only note on the record. It checks email setup with `resolveSmtpConfiguration`.
- Audit action: `GRANT_SIGN_IN` (entity `Employee`), plus `loginEmail` in the `UPDATE` event's new values.

## Staging check

`e2e/staging-no-email-person.spec.ts`. Run it with `E2E_SPECS=e2e/staging-no-email-person.spec.ts`; it isn't in the default list yet.
1. The admin enters a person with no email, and the people approver approves them.
2. The record shows the no-sign-in note, and the directory row shows the tag.
3. HR adds an email. The note changes to "Sign-in created", with the email-isn't-set-up instructions (staging has no email).
4. The admin follows the note's link and sets a temporary password.
5. The new person signs in, is sent to choose their own password, and gets in. The note is then gone.

## Rollback

Application only, with no data changes. Redeploy the previous version. People added without an email stay as they are, and Personal email becomes required again on New person.
