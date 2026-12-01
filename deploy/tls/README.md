# Production HTTPS cut-over

This change ships as **v0.11.1** (HTTPS only; no other changes). Publishing it to `deploy/ubuntu-portainer` and redeploying switches everyone to HTTPS at the same moment, so it is done as a planned cut-over.

Rehearsed on 1 Dec 2026: the production certificate verified against the office CA, HTTP and `:3002` redirect to `https://10.1.1.40/…` (path kept), pages load through the proxy, and TLS 1.1 is refused. Staging has run the same proxy with Secure cookies since v0.9.0.

## What changes

| Before | After |
|---|---|
| `http://10.1.1.40:3002` straight to the app | **`https://10.1.1.40`**, through the edge proxy (`deploy/edge/edge-proxy.mjs`, shipped in the app image; the same proxy has been tested on staging) |
| Session cookies sent over plain HTTP | Secure cookies, TLS 1.2+ |
| — | `http://10.1.1.40` and old `:3002` bookmarks redirect to HTTPS |

The app container no longer publishes a port; only the edge proxy is reachable. **There are no database changes.**

## Certificate

- Issued by the office's local certificate authority: `~/.config/hr-tls/ca/ca.crt`. The authority's private key stays in `~/.config/hr-tls/ca/` (mode 600) and must never be copied off the server except into the encrypted backup.
- Server certificate: `~/.config/hr-tls/production/server.crt` (IP 10.1.1.40, valid until March 2029).
- **Install `ca.crt` as a trusted root on every office PC and phone that uses the app:**
  - Windows: double-click → Install Certificate → Local Machine → "Trusted Root Certification Authorities"
  - macOS: Keychain Access → System → Always Trust
  - iOS / Android: install the profile and enable full trust
- Until a device trusts it, browsers show a warning.

## Cut-over steps (about 10 minutes; do it outside payroll processing)

1. Install `ca.crt` on the office PCs (above).
2. In Portainer → stack **hr-app** → Environment variables, set:
   - `APP_BASE_URL=https://10.1.1.40`
   - `AUTH_COOKIE_SECURE=true`
   - Leave `ENABLE_HSTS=false` for the first week. Turn it on once everything works over HTTPS.
3. Claude backs up, tags v0.11.1 and publishes it to the deploy branch (on your go-ahead); you **Pull and redeploy** the stack.
4. Open `https://10.1.1.40`. Everyone signs in once more, because old cookies were for HTTP.
5. Check that `http://10.1.1.40:3002` redirects, sign-in works, a payslip PDF downloads, and the ACH preview loads.

## Rollback

Set `APP_BASE_URL=http://10.1.1.40:3002` and `AUTH_COOKIE_SECURE=false`, then redeploy the previous tag (`v0.11.0`). No data is affected.
