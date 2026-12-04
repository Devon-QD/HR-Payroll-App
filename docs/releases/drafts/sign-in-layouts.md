# Draft for the next release — Sign-in page layouts

> Draft. Not released. Fold into the next version's notes (after v0.48.0 and v0.49.0; likely v0.50.0).

| | |
|---|---|
| Branch | `claude/login-layouts` (from v0.47.0) |
| Migrations | **None.** The choice is one new `DomainSetting` row (`ui.login_layout`), created the first time someone saves a layout. No row means Split, so nothing changes until an administrator picks another layout. The sign-in background row (`ui.login_backdrop`, with the uploaded image) is never touched. |
| Server setup | None. |
| Verified | Typecheck ✓ · unit tests 2,262 ✓ (new: `login-layout.test.ts`, 4 tests; token-lint allowance lowered) · lint ✓ (0 errors, 43 existing warnings, none in these files) · guarded image build ✓ (`turhc-connect-app:login-layouts-staging`) · staging (4 Dec 2026): `staging-login` 5/5 ✓. All three layouts on desktop and phone, light and dark, plus Forgot password. Audit rows checked (Split → Full background → Minimal → Split, with old/new values). The `ui.login_backdrop` row was unchanged, and the spec put Split back. Screenshots: `~/hr-baselines/20261204T130130Z/` |

## What's in it

**A choice of sign-in page layout** (owner request, 4 Dec 2026)

Settings → Appearance → **Sign-in layout** offers three layouts:

1. **Split** (as today, the default). The background image, or the illustration when there is no image, on the left and the form on the right. On phones the background is a short banner above the form.
2. **Full background**. The background image (or the illustration on the organisation colour) fills the screen, and the form floats on a solid card in the centre. A soft dark shade at the top keeps "Welcome back" readable on any photo. The card is solid, so the form reads the same on any image. On phones the card sits over the image.
3. **Minimal**. A centred card on a soft wash of the organisation colour and area colours. It doesn't use the background image. It is the calmest of the three and suits any colour theme.

- **Live preview**: each choice shows a small picture of the layout. Choosing one shows a larger desktop and phone preview, marked "not saved yet", before you press **Save layout**. **Undo** goes back to the saved one.
- **Same layout everywhere**: Sign in, Forgot password, Set password (invites and resets) and Two-step verification.
- **Audit**: each change records "Sign-in layout: Split → Full background." with the old and new value.
- **Who can change it**: administrators (`administration.manage` or `administration.manage_organization`), as for the sign-in background. Others see the choice but can't change it.
- The sign-in background settings (your own image, overlay, colour, focus point) still apply to Split and Full background.

**Also**
- **No empty strip at the right edge** of the sign-in pages: they no longer reserve space for a scrollbar they don't need, so the background reaches the edge.
- **Dark mode on the sign-in pages**: the labels, fields and cards now use the app's colour tokens. Someone who left the app in dark mode used to see dark text on a dark panel; it is now readable. The organisation colour gets the same lighter dark-mode accent as the signed-in app (dark text on the Sign in button, light links). Light mode looks the same as before.
- **The password pages** (Forgot password, Set password, Two-step) now take the organisation colour for their buttons and links, like the sign-in page.

## Accessibility

- The three layouts are ordinary radio buttons in a labelled group. They work with the keyboard (arrow keys, Space) and have a visible focus ring. Each one has a short description.
- On the sign-in pages: one `main` landmark, a "Welcome" region and the "Sign in" heading. The background is decorative (hidden from screen readers). Focus starts in the email field, as before.
- Contrast: the form is always on a solid card (or the solid Split panel). Text over the image sits on a shade. Both light and dark mode use the checked token colours.

## For developers

- `src/modules/appearance/lib/login-layout.ts`: `LOGIN_LAYOUTS` (`split`, `backdrop`, `gradient`), labels, and `parseLoginLayoutSetting` (anything unknown means `split`).
- `src/modules/appearance/actions/login-layout.ts`: `saveLoginLayout`. It is audited (`UPDATE` on `DomainSetting`/`ui.login_layout`), refuses unknown values, saves nothing when the layout is unchanged, and revalidates `/login` (layout) and Settings → Appearance.
- `getLoginLook()` now returns `layout` too. If the layout can't be read, the page falls back to Split, so sign-in never fails because of it.
- `src/modules/auth/components/sign-in-shell.tsx`: `SignInShell` lays out all four sign-in pages. `framed` adds the logo and, in the card layouts, the card. `sign-in-backdrop-art.tsx` (image + overlay, or illustration) is shared with the Settings preview.
- `src/modules/appearance/components/login-layout-form.tsx` uses `useKeepValuesFormAction`.
- The shell sets `--palette-primary(-hover)` inline. `globals.css` derives `--primary`, `--ring` and `--focus-ring` from it under `[data-sign-in-shell]`, with the dark-mode mix under `html.dark`, and turns off `scrollbar-gutter` on those pages (`html:has([data-sign-in-shell])`).
- The token lint allowance no longer lists the sign-in files (`login-form.tsx`, `password-link-forms.tsx`, `app/login/page.tsx`).

## Staging check

`e2e/staging-login.spec.ts` (in the default run). The admin picks each layout through Settings, checking the preview follows the choice before saving. For each layout the spec checks:
- desktop and phone, in light and dark mode;
- the Forgot password page uses the same layout;
- the card is centred (card layouts), and the background fills the screen (Full background) or stays a short banner on phones (Split);
- no sideways scrolling, keyboard order email → "Forgot password?" → password, and readable labels in dark mode.

Screenshots go to the baseline folder (`login-<layout>-desktop|phone[-dark].png`, `login-<layout>-forgot-desktop.png`, `login-settings-preview.png`). At the end the spec puts back the layout it found. This leaves the setting row and its audit lines in staging.

## Rollback

Application only. Redeploy the previous version: the sign-in page goes back to Split whatever was chosen. The `ui.login_layout` row stays and does nothing.
