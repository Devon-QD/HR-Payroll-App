# Leave routing agreement — legacy vs workflow engine

Generated 2026-12-01T20:34:24.951Z. Definitions synced (inserts only).

| Section | Compared | Identical | Explained differences | Unexplained |
|---|---|---|---|---|
| Historic and test requests | 7 | 7 | 0 | 0 |
| Employee × category matrix | 44 | 40 | 4 | 0 |

- Requests without a route (recorded past leave / pre-pipeline): 0
- Historic requests whose policy changed since submission: 0
- Difference codes (historic): {}; (matrix): {"ENGINE_FALLBACK":4}
- Board subjects checked: 8; Board findings: 0
- Balances checked: 65; balance findings: 0
- Stored engine instances: {"total":6,"shadow":6,"authoritative":0,"agreeing":6,"disagreeing":0}

## Differences

| Section | Key | Status | Code | Detail |
|---|---|---|---|---|
| matrix | 15/SICK |  | ENGINE_FALLBACK | Legacy refused (No available leave authorizer was found above General Manager. Set an acting assignment or reporting line under Organization.); engine routed via HR_FALLBACK. |
| matrix | 15/VACATION |  | ENGINE_FALLBACK | Legacy refused (No available leave authorizer was found above General Manager. Set an acting assignment or reporting line under Organization.); engine routed via HR_FALLBACK. |
| matrix | 15/PERSONAL |  | ENGINE_FALLBACK | Legacy refused (No available leave authorizer was found above General Manager. Set an acting assignment or reporting line under Organization.); engine routed via HR_FALLBACK. |
| matrix | 15/OTHER |  | ENGINE_FALLBACK | Legacy refused (No available leave authorizer was found above General Manager. Set an acting assignment or reporting line under Organization.); engine routed via HR_FALLBACK. |

## Per-request (historic and test)

| Request | Employee | Category | Status | Steps compared | Result | Policy unchanged |
|---|---|---|---|---|---|---|
| LR-20261201-0001 | 12 | PERSONAL | PENDING_APPROVAL | 1 | identical | yes |
| LR-20261201-0002 | 12 | PERSONAL | RETURNED | 1 | identical | yes |
| LR-20261201-0003 | 12 | PERSONAL | APPROVED | 2 | identical | yes |
| LR-20261201-0004 | 12 | PERSONAL | PENDING_APPROVAL | 1 | identical | yes |
| LR-20261201-0005 | 12 | PERSONAL | RETURNED | 1 | identical | yes |
| LR-20261201-0006 | 12 | PERSONAL | APPROVED | 2 | identical | yes |
| LR-20261201-0007 | 12 | PERSONAL | PENDING_APPROVAL | 1 | identical | yes |
