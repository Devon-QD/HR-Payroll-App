# Phase E — statutory settings replay evidence (2026-12-01)

Branch `claude/phase-e-statutory-settings-c7d9df` vs `release/v0.9.0`, replayed with
`scripts/replay-statutory-settings.ts` against the latest daily backup
(`hr-payroll-20261201T161649Z`, migration head `20261201120000`) restored into a
throwaway `postgres:16-alpine` on an `--internal` Docker network. Base ran after
deploying the v0.9.0 migrations; the branch ran after additionally deploying
`20261201173000_gratuity_fallback_policy_setting`. Decrypted files, container and
network were removed afterwards. Counts only.

| Check | Result |
|---|---|
| Posted payslips recomputed (draft-recalc path, pay-run lines included) | 67 / 67 on both builds |
| Branch figures identical to release figures (gross, deductions, net, PAYE, NIS ee/er, HS) | **67 / 67** |
| Recompute equal to the stored posted snapshot | 65 / 67 on both builds (2 pre-existing, unchanged by this branch) |
| Dec 2026 live previews identical (active payroll payees) | **19 / 19** |
| Jan 2027 live previews identical | **19 / 19** |
| Contract gratuity estimates identical (policy + fallback resolution) | **10 / 10** (0 use the fallback) |
| What-if with draft = current: draft equals current | **67 / 67** rows (4 posted periods) |
| What-if "current" side equals the live recompute | **67 / 67** |
| Gratuity fallback setting seeded / equals the old hard-wired policy | 1 org seeded · equal |
| Migration re-run (idempotent) | `INSERT 0 0` |
| Gratuity config warnings on current data | 0 |
| PAYE tax-year warning: Dec 2026 / Jan 2027 period | no / **yes** ("2026 rates carry forward…") |
| Tax-profile/TD1 readiness flags, 19 active payees | 2026: 18 (4 no profile, 14 profile without TD1) · 2027: 19 (8 board) |
