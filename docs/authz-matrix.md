# Authorization matrix (org-wide RBAC)

**Scope:** Capability codes seeded in `prisma/seed-access-roles.ts`.  
**Helpers:** `requireCapability` / `requireActor` / `assertSession`, module `require*Access` loaders, `proxy.ts` session gate.  
**Action audit:** `src/modules/auth/lib/server-action-auth-audit.test.ts` fails if a `"use server"` module under `src/**/actions/**` omits a recognized helper (allowlist: login/logout only).  
**Not in this matrix:** Manager record-scope / field-level ACL (deferred).

## Roles × capabilities (summary)

| Capability area | EMPLOYEE | LEAVE_APPROVER | HR_CLERK | HR_LEAVE_OFFICER | HR_ADMIN | PAYROLL_CLERK | PAYROLL_OFFICER | HR_PAYROLL_ADMIN | SYSTEM_ADMIN |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Self-service (`people.profile.view_own`, `leave.request`, `notification.view_own`) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `leave.approve` | | ✓ | | ✓ | ✓ | | | ✓ | ✓ |
| `leave.manage` | | | | ✓ | ✓ | | | ✓ | ✓ |
| `people.directory.view` | | | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `people.manage` | | | ✓ | | ✓ | | | ✓ | ✓ |
| `contracts.view` / `contracts.manage` | | | ✓ | | ✓ | | | ✓ | ✓ |
| `documents.view` | | | ✓ | | ✓ | | | ✓ | ✓ |
| `assets.view` / `assets.manage` | | | ✓ | | ✓ | | | ✓ | ✓ |
| ESS own assets (`people.profile.view_own` + feature; no `assets.*`) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `reports.view` | | | | | ✓ | | | ✓ | ✓ |
| `payroll.view` / setup / manage (+ banking fine-grain) | | | | | | partial | full | full | ✓ |
| `administration.view` / `administration.manage` / identity.* | | | | | | | | | ✓* |

\*System admin bypasses all checks via `can` / `canAny`. Other admin-capable roles may hold selected `administration.*` / `identity.*` grants when assigned.

## Enforcement layers

| Layer | What it does |
| --- | --- |
| `proxy.ts` | Session cookie; public `/login`, `/privacy`; must-change-password gate. **Server actions:** unauthenticated POSTs always pass (login + logout from any URL); authenticated `mustChangePassword` only on `/account/change-password`. Action IDs are not path-bound — action-level helpers remain authoritative. |
| Layout gates | e.g. `/administration` → `administration.view` |
| Page / data loaders | `requirePeople*`, `requirePayroll*`, `requireAssets*`, `requireReports*` |
| Server actions | Prefer `requireActor(...)` (capability + session + password-change gate). Self-service may use `assertSession` / `requireCurrentUser` / `requireCurrentEmployeeUser`. Soft `getCurrentUser` alone is not enough for the audit. |
| API routes | Explicit `getUserCapabilities` + 403 (e.g. `/api/people/search`) |

## Holes fixed in this pass

- `getUserAccess` now scopes by session organization (blocks cross-org ID lookup).
- User account detail page requires `administration.view` / `identity.user.view` / `identity.user.update` before load.
- Assets: `getAssetById` / `getAssetForEdit` org-scoped; `/assets/export` returns 401/403/404 (not UI-only); ESS `/me/assets` + `/me/assets/[id]` limited to own current assignments (no cross-employee id guessing).

## Remaining gaps (documented, not invented this pass)

- Admin layout capability check runs in Suspense parallel to children — prefer page/data guards for sensitive reads.
- Many admin list getters rely on layout `administration.view` only; fine-grained `identity.*` on every getter is incomplete.
- No manager/department record-scope; leave approve uses approver assignment, not generic MSS scope.
- Field-level masking (NIS/BIR/salary) is selective, not a central policy.
- MFA / SSO not implemented (see roadmap P1-05 / P5-04).
- Proxy cannot bind a `next-action` id to a named export; posting a privileged action id to `/login` still reaches the action (must fail inside `requireActor`).
