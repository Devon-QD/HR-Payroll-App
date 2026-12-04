# Draft for the next release — EdgeConnect product brand

> Draft. Not released. Fold into the next version's notes (after v0.50.0 appraisals/JD uploads and v0.51.0 sign-in layouts; likely v0.52.0).

| | |
|---|---|
| Branch | `claude/edgeconnect-brand`: on the release line `claude/record-tabs-steady` (v0.50.0 in progress, appraisals merged) **with `claude/login-layouts` merged in**, so it releases after v0.51.0 and the sign-in shell already carries the brand. |
| Migrations | **None.** No database, permission or workflow change. No setting is written. |
| Server setup | None. (`SMTP_FROM_NAME` still wins over the default sender name if set.) |
| Logo | The owner's original Inverted Edge logo: a 2048×2048 transparent PNG, the same file uploaded as the organisation logo in production on 4 Dec 2026 (sha256 `1dd649f6…74de5`). It is committed byte for byte as `public/brand/edgeconnect/inverted-edge-mark.png`, and the icons are built from it. The violet `#4808f8` is the file's single opaque colour. |
| Verified | Typecheck ✓ · unit tests 2,309 ✓ (incl. new `src/config/brand.test.ts`, 6 tests, which pins the logo file hash; `palettes.test.ts` updated) · lint ✓ (0 errors; the 43 existing warnings, none in these files) · guarded image build ✓ (`turhc-connect-app:edgeconnect-staging`) · staging (4 Dec 2026): new `staging-brand` 7/7 (light + dark) ✓, `staging-organization` 5/5 ✓ (footer check updated), `staging-login` 2/2 ✓, `staging-logo` 1/1 ✓. Screenshots: `~/hr-baselines/edgeconnect-20261204T174908Z/brand-*.png` (sign-in desktop/phone, app, sidebar expanded/collapsed, phone top bar, loading, headcount report, favicon), all light and dark. |
| Known, not from this change | In dark mode the v0.49 sign-in form shows dark labels on its always-white panel; `claude/login-layouts` (v0.51.0) fixes that. Staging TURHC has a stored colour theme, so it stays teal there; violet shows only for organisations that never picked a theme. |

## What's in it

**The app is now EdgeConnect, a product of Inverted Edge Solutions Limited** (owner request, 4 Dec 2026: "only my brand will be shown as the brand of the software, sleekly placed")

- **EdgeConnect is the only brand mark.** The organisation's uploaded logo (Settings → Appearance) is no longer shown anywhere: sidebar, phone top bar, sign-in pages, loading screen, emails and printed reports.
- **The organisation's name stays, quietly**, so people know which organisation they're in (and staging stays recognisable): a small grey line under the wordmark in the sidebar, the welcome line on the sign-in page, the heading of reports and the top of emails.
- **Sidebar.** One lockup at the top, the Inverted Edge mark beside "EdgeConnect" with the organisation's name under it, and the collapse button on the right. There is no second logo row. Collapsed, only the mark shows.
- **Sidebar footer.** "A product of Inverted Edge Solutions Limited" (opens inverted-edge.com in a new tab), then "EdgeConnect v0.x.y · © 2026". The year and version update themselves. The version moved here from the header.
- **Phones.** The top bar shows the mark next to the menu button.
- **Sign-in pages.** The lockup appears once, at the top of the form panel (Split) or the card (Full background, Minimal), in all three layouts. Below the form: the privacy link, "A product of Inverted Edge Solutions Limited" and "EdgeConnect v0.x.y · © 2026". In the Split layout, Forgot password, Set password and Two-step verification show the lockup at the top too. In the card layouts those pages keep their own card without it, because the wordmark would sit on the photo.
- **Loading screen.** The first load shows the lockup above the page outline. No animation.
- **Browser tab icon.** The Inverted Edge mark: `app/icon.png` (512 px), `favicon.ico` (16/32/48 px) and the iPhone home-screen icon, all scaled down from the 2048 px original.
- **Emails.** System emails (invites, password resets, inbox digests, notifications) keep the organisation's name at the top. They gain a thin violet top edge, a violet action button and a footer line: "Sent with EdgeConnect · A product of Inverted Edge Solutions Limited · © 2026". The default sender name is EdgeConnect when none is set in Settings (a saved sender name is unchanged).
- **Printed reports and documents.** Every report print view, the single payslip, the annual PAYE projection and the employee file end with one small grey line: the lockup, then "Generated with EdgeConnect v0.x.y · A product of Inverted Edge Solutions Limited · © 2026". Batch payslip sheets are unchanged so they still fit two or three to a page. Excel exports name EdgeConnect / Inverted Edge Solutions Limited as the workbook's author.
- **Settings → Appearance no longer has the Logo card.** **Nothing is deleted:** a logo uploaded earlier stays stored (`core.domain_settings`, `organization.logo`), unused, and `/brand-logo` still serves it, so it can be brought back without data loss.
- **Payslip watermark: unchanged, on purpose.** Payroll → Settings → Payslip appearance is a separate setting (default / custom / none). Its default is TURHC's crest. Set it to **None** there to remove it from payslips, or ask for the default to change.

**Violet is the default accent**

- A new colour theme, **EdgeConnect Violet** (`#4808f8`, hover `#3b07cb`; white text on it is about 8:1), is first in Settings → Appearance and is the default.
- **An organisation that already picked a theme keeps it**, including Trust Blue (still offered). An organisation with an old brand accent keeps the matching theme. Only an organisation that never chose a colour (and the sign-in page before anyone signs in) changes from Trust Blue to violet. To keep blue, pick **Trust Blue** in Settings → Appearance.
- Dark mode derives a lighter violet automatically, like the other themes. Area colours (HR, Payroll, Assets) are unchanged.

**Type and look**

- "EdgeConnect" is set in Inter SemiBold with slightly tightened spacing, in one neutral colour: near black (`#17181c`) in light mode, off-white (`#f1f2f4`) in dark mode. It never takes the accent colour.
- The Inverted Edge logo is shown from the supplied file, at a set height only, so its geometry, proportions and colour are never changed. No gradients, shadows or animation.

## Replacing the logo later

1. Save the new file over `public/brand/edgeconnect/inverted-edge-mark.png` (or add an SVG and point `productBrand.markSrc` at it).
2. Run `node scripts/brand/build-icons.mjs` to rebuild `app/icon.png` (or `app/icon.svg`), `app/favicon.ico` and `app/apple-icon.png`.
3. Update the file hash in `src/config/brand.test.ts`, and the violet in `brand.ts`, `globals.css` and `palettes.ts` if it changes.

## Sign-in layouts (v0.51.0)

This branch already contains `claude/login-layouts`. The lockup sits in `SignInShell` (`src/modules/auth/components/sign-in-shell.tsx`), and `app/login/page.tsx` uses the product footer. When the release line merges login-layouts first, merging this branch afterwards brings no sign-in conflicts.

## Changed files

- New: `src/config/brand.ts`, `src/components/brand/*` (lockup, footer signature, document footer, CSS), `public/brand/edgeconnect/inverted-edge-mark.png` (original logo), `app/icon.png`, `app/apple-icon.png`, `app/favicon.ico` (rebuilt), `scripts/brand/build-icons.mjs`, `src/config/brand.test.ts`.
- Changed: sidebar (one lockup, organisation name as caption, no org logo row), Settings → Appearance (logo card removed), sign-in shell, top bar, root loading screen, sign-in footer, system email wrapper, print views, xlsx author, theme palettes (+ CSS tokens), app config (`displayName` "EdgeConnect", copyright holder "Inverted Edge Solutions Limited"), `e2e/staging-organization.spec.ts` (footer check).
