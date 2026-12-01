# Phase B L1–L3 — before / after screenshots

Captured 1 Dec 2026 with Playwright (Chromium, reduced motion) against a throwaway
Postgres seeded with `prisma/seed.ts` only (fictional data). Each sheet shows
**Before** (`a3d3a2b`) · **After, Trust Blue** · **After, Emerald**.
Desktop 1440×900 (shown at 50%), mobile 390×844 (80%).

| Sheet | Shows |
|---|---|
| 01 dashboard, 02 people, 09 payroll, 10 settings, 11 reports | Palette tokens, tinted sidebar, Inter |
| 03 department, 04 position edit, 05 role, 06 user | Record name in the header crumb; in-page back arrow gone; mobile "‹ parent" |
| 07 appearance | New Settings → Appearance picker (404 before) |
| 08 org edit | Brand-accent picker replaced by a pointer to Appearance |
| p1–p5 print | Print documents unchanged: pixel diff vs before is only the "Generated at" timestamp (p1 Emerald also lists the new theme-change audit event) |
| confirm-dialog | ConfirmDialog replacing `window.confirm` (department delete) |

Keyboard check on the confirm dialog: focus opens on Cancel, Tab stays in the
dialog (cycles via Base UI's focus guard), Escape closes, focus returns to the
"Department actions" trigger, page scroll is locked while open.
