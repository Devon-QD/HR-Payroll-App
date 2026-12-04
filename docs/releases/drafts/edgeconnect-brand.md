# Draft for the next release — EdgeConnect product brand

> Draft. Not released. Fold into the next version's notes (after v0.50.0 appraisals/JD uploads and v0.51.0 sign-in layouts; likely v0.52.0).

| | |
|---|---|
| Branch | `claude/edgeconnect-brand` (from v0.49.0, `claude/record-tabs-steady`) |
| Migrations | **None.** No database, permission or workflow change. No setting is written. |
| Server setup | None. (`SMTP_FROM_NAME` still wins over the default sender name if set.) |
| Blocker | **The original Inverted Edge logo file has not been supplied yet.** Every place shows a clearly marked placeholder (`public/brand/edgeconnect/inverted-edge-mark.svg`, dashed square marked "LOGO"). Do not release until it is replaced — see "Swapping in the original logo". The violet `#4f1bf0` is provisional (from the mock-up) until the owner confirms the exact hex. |
| Verified | Typecheck ✓ · unit tests 2,309 ✓ (+ new `src/config/brand.test.ts`, 6 tests; `palettes.test.ts` updated) · lint ✓ (0 errors; the 43 existing warnings, none in these files) · guarded image build ✓ (`turhc-connect-app:edgeconnect-staging`) · staging (4 Dec 2026): new `staging-brand` 7/7 (light + dark) ✓, `staging-organization` 5/5 ✓ (footer check updated), `staging-login` 2/2 ✓, `staging-logo` 1/1 ✓. Screenshots: `~/hr-baselines/edgeconnect-20261204T173608Z/brand-*.png` (sign-in desktop/phone, app, sidebar expanded/collapsed, phone top bar, loading, headcount report, favicon), all light and dark. |
| Known, not from this change | In dark mode the v0.49 sign-in form shows dark labels on its always-white panel; `claude/login-layouts` (v0.51.0) fixes that. Staging TURHC has a stored colour theme, so it stays teal there; violet shows only for organisations that never picked a theme. |

## What's in it

**The app is now EdgeConnect, a product of Inverted Edge Solutions Limited** (owner request, Dec 2026)

- **Your organisation's own logo and name stay.** The logo uploaded in Settings → Appearance (for example TURHC's) shows exactly as before. EdgeConnect is added beside it as the permanent product brand; it can't be changed or hidden in settings.
- **Sidebar.** The EdgeConnect lockup (the Inverted Edge logo beside the word "EdgeConnect") sits at the top, with the collapse button. Your organisation's logo and name are directly underneath. Collapsed, the sidebar shows the Inverted Edge logo above your organisation's logo.
- **Sidebar footer.** "A product of Inverted Edge Solutions Limited" (opens inverted-edge.com in a new tab), then "EdgeConnect v0.x.y · © 2026". The year and version update themselves. The version moved here from under the organisation name.
- **Phones.** The top bar shows the Inverted Edge logo next to the menu button (the sidebar is off-screen on phones).
- **Sign-in page.** Your organisation's logo stays above the form. Under it, the EdgeConnect lockup and the same footer line replace the bare version number.
- **Loading screen.** The first load shows the EdgeConnect lockup above the page outline. No animation.
- **Browser tab icon.** The Inverted Edge logo (`app/icon.svg`, crisp at any size; `favicon.ico` and the iPhone home-screen icon are built from the same file).
- **Emails.** System emails (invites, password resets, inbox digests, notifications) keep your organisation's name at the top. They gain a thin violet top edge, a violet action button and a footer line: "Sent with EdgeConnect · A product of Inverted Edge Solutions Limited · © 2026". The default sender name is EdgeConnect when none is set in Settings (a saved sender name is unchanged).
- **Printed reports and documents.** Every report print view, the single payslip, the annual PAYE projection, the employee file and job descriptions end with one small grey line: the EdgeConnect lockup, "Generated with EdgeConnect v0.x.y · A product of Inverted Edge Solutions Limited · © 2026". The organisation stays the document's heading. Batch payslip sheets (two or three to a page with cut guides) are unchanged so they still fit. Excel exports name EdgeConnect / Inverted Edge Solutions Limited as the workbook's author.

**Violet is the default accent**

- A new colour theme, **EdgeConnect Violet** (`#4f1bf0`), is first in Settings → Appearance and is the default.
- **An organisation that already picked a theme keeps it**, including Trust Blue (still offered). An organisation with an old brand accent keeps the matching theme. Only an organisation that never chose a colour (and the sign-in page before anyone signs in) changes from Trust Blue to violet. To keep blue, pick **Trust Blue** in Settings → Appearance.
- Dark mode derives a lighter violet automatically, like the other themes. Area colours (HR, Payroll, Assets) are unchanged.

**Type and look**

- "EdgeConnect" is set in Inter SemiBold with slightly tightened spacing, in one neutral colour: near black (`#17181c`) in light mode, off-white (`#f1f2f4`) in dark mode. It never takes the accent colour.
- The Inverted Edge logo is shown from the supplied file, at a set height only, so its geometry, proportions and colour are never changed. No gradients, shadows or animation.

## Swapping in the original logo

1. Save the original logo (symbol only, SVG preferred) over `public/brand/edgeconnect/inverted-edge-mark.svg`. If it is a PNG, save it as `inverted-edge-mark.png` (at least 1024 px tall) and point `productBrand.markSrc` at it.
2. In `src/config/brand.ts` set `markIsPlaceholder: false`, and set `violet` to the confirmed hex (also `--brand-violet` and the `edge` palette in `app/globals.css` and `src/lib/theme/palettes.ts`; `brand.test.ts` checks they agree).
3. Run `node scripts/brand/build-icons.mjs` to rebuild `app/icon.svg`, `app/favicon.ico`, `app/apple-icon.png` and the @1x/@2x/@4x PNGs.
4. Re-run the unit tests (`src/config/brand.test.ts` fails while the flag and the file disagree).

## Merging with v0.51.0 (sign-in layouts)

`claude/login-layouts` rewrites `app/login/page.tsx` into `sign-in-shell.tsx` and makes the sign-in pages follow dark mode. When merging, keep its version and place `<EdgeConnectLockup size="sm" />` and `<ProductSignature />` where it shows the build label, **without** the `ec-on-light` / `ec-rule-light` classes (those only exist because today's form panel is always white).

## Changed files

- New: `src/config/brand.ts`, `src/components/brand/*` (lockup, footer signature, document footer, CSS), `public/brand/edgeconnect/inverted-edge-mark.svg` (placeholder), `app/icon.svg`, `scripts/brand/build-icons.mjs`, `src/config/brand.test.ts`.
- Changed: sidebar, top bar, root loading screen, sign-in footer, system email wrapper, print views, xlsx author, theme palettes (+ CSS tokens), app config (`displayName` "EdgeConnect", copyright holder "Inverted Edge Solutions Limited"), `e2e/staging-organization.spec.ts` (footer check).
