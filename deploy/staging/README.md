# Staging

Staging is an isolated copy of the application on the same server, with anonymised data. Use it to test changes before they go to production.

| | |
|---|---|
| URL | **https://10.1.1.40:3443** (http://10.1.1.40:3080 redirects to it) |
| Sign-in | `~/.config/hr-staging/credentials.txt` on the server (mode 600). Every staging account uses the same staging password; the file names an administrator login. |
| Refresh | `deploy/staging/refresh-staging.sh` (about 15 s). Rebuilds staging from the newest nightly backup. |
| Image | `turhc-connect-app:staging`. Build from the branch under test with `~/.local/lib/host-guard/safe-build.sh -- -t turhc-connect-app:staging .` (never a plain `docker build`; see deploy/host-guard/README.md) |

## Isolation

- **Own stack** (`hr-staging`): its own containers, networks, volumes, database (`turhc_staging`) and secrets (`~/.config/hr-staging/staging.env`). Nothing is shared with production.
- **No internet access.** The app and database sit on an `internal` Docker network; only the small edge proxy (`deploy/edge/edge-proxy.mjs`) is reachable from the office network. Each refresh **verifies** the app cannot reach the internet. Email and background jobs are also switched off, and the SMTP settings are removed from the copy.
- **Production is never touched.** Data comes only from the encrypted nightly backup bundle, decrypted into a private temporary folder that is deleted afterwards.

## Anonymisation (`anonymize.sql`, `placeholder-uploads.py`, `rekey-bank.mjs`)

**What changes:**
- **People:**
  - names are replaced with fictional ones that never match a real name
  - email addresses become `@staging.invalid`
  - phone numbers, addresses and emergency contacts are replaced
  - dates of birth keep only the year
  - NIS, BIR and ID numbers are fake
- **Every text and JSON column**, payslip snapshots included, is scrubbed of real names, emails, phones and statutory numbers.
- **Free-text notes, reasons and comments** become "Staging text".
- **Audit, sessions and email:**
  - audit before/after values, IP addresses and browsers are cleared
  - sessions, sign-in tokens and the email outbox are deleted
- **Bank accounts:** every number becomes a fictional one, encrypted with the staging key, so ACH previews work without real numbers.
- **Documents:** every uploaded file becomes a placeholder, and employee folder names become `<n>-employee`.

**What stays the same:** pay amounts and statutory settings, so payroll calculations match production behaviour. Access is limited to administrators.

**Safety checks:**
- A **leak check** compares every text column against the list of real values. If any real value remains, the whole transaction rolls back and the staging database is emptied.
- The list of real values is dropped before the transaction commits.
- The script refuses to run on any database whose name does not contain "staging".

## Certificates

The staging certificate is issued by a local certificate authority (`~/.config/hr-tls/ca/ca.crt`). To remove browser warnings, install `ca.crt` as a trusted root on office PCs. The same authority will be used for production HTTPS.
