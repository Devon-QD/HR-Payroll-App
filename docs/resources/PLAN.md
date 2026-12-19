# Resources: assessment and phased plan

Owner's brief (2026-12-19): unify Assets and Inventory as one **Resources** module with two specialised engines. Unify the experience and the shared infrastructure, not the business logic. This is an enhancement, not a rebuild.

## Where the app already stands

| Brief asks for | Today | Verdict |
|---|---|---|
| Two engines, not one overloaded table | Assets live in `assets.*` (asset, assignment, verification, documents). Inventory lives in `inventory.*`: an append-only ledger with balances that only the stock engine writes. | **Keep.** This is the brief's own principle. |
| Shared organisation, employees, departments, locations | Both use `core.locations` (one tree), departments and employees. Inventory adds `inventory.location_settings` ("holds stock") on top of the shared tree. | **Keep.** Locations are created once. Shelves and bins are child locations. |
| Shared permissions, audit, notifications, approvals | Both use the same permission system (`assets.*`, `inventory.*`), `audit.events`, notifications and the governance engine (Workflow Studio). | **Keep.** Inventory approvals arrive with R2. |
| Compatibility: toner ↔ printers | `inventory.compatibility` lists one asset or every asset of a model (v0.194.0). The item page lists machines; the asset page has a Consumables card. | **Done.** R3 adds cost and frequency. |
| Fitting kept apart from actual use | The card shows "fits" and, separately, last issued and total issued, counting only issues that stand. | **Done.** |
| Ledger integrity: no negative stock, idempotency, concurrency, reversals | Stock engine: row locks in a fixed order, idempotency keys, reversals, reconciliation, stocktakes with approval. | **Done** (phases 1–4). |
| Unknown history allowed | Assets record date and cost certainty (exact, estimated, unknown). | **Keep.** |
| Offboarding: assets to recover | `exit-assets` and the Joining and leaving tab list what a leaver holds. Consumables are never "held", so they never appear. | **Keep.** R3 adds reserving equipment for starters. |
| Inspection panels per type | Inventory: quantity first (v0.191.0). Assets: custody first (v0.192.0). Shared panel parts. | **Done.** |
| One name and navigation | Sidebar says "Assets", with Register, Inventory, Locations, Departments, Verification / Work / Setup. Inventory has its own tabs. | **Gap → R1.** |
| Unified overview dashboard | The asset overview exists. Inventory has stock tiles only. | **Gap → R1.** |
| Inventory alerts in Needs you and notifications; requests; reservations | Not built (inventory phase 5). | **Gap → R2.** |
| Suppliers shared | Inventory has a supplier register. Assets have a free-text `supplierName`. | **Gap → R3.** Additive: an optional supplier link on assets; the existing text is kept. |
| Consumables cost and cost of ownership on the asset | Not built. | **Gap → R3.** |
| Maintenance (records, schedules, alerts) | Not built. Assets have an "In repair" status only. | **Gap → R4.** New tables. |
| Unified reports, expenditure, cost of ownership | Asset reports and the inventory Movements Excel exist. | **Gap → R5** (inventory phase 7). |
| Gallery view, quick actions, keyboard, mobile | The People list has a gallery view; inventory and assets have table plus panel. | **Gap → R6** (inventory phase 8). |

## Decisions that differ from the brief

1. **URLs stay `/assets/...`.** Only the name changes to Resources, so bookmarks, links in emails, QR labels and printed asset labels keep working. A move to `/resources/...` would also rewrite printed QR codes, so it is not worth doing.
2. **No "stocked equipment → asset" conversion now.** Bulk receive already registers laptops one by one with serials as they arrive, so nothing is counted twice. The brief says to keep the simpler flow where it fits. Revisit if equipment is ever bought in bulk and tagged later.
3. **Categories stay per engine.** Asset categories carry custody and depreciation fields; inventory categories carry units and stock levels. They are shown side by side in Management, not merged.
4. **No new accounting.** Costs come from what is already recorded: purchase cost, receipt costs, and the weighted average on issues.

## Phases (each released and installed when staging passes)

- **R1 — Resources identity and Overview.** Rename the module to Resources. Regroup the sidebar into Overview / Assets / Inventory / Operations / Management, with every existing page kept and the same URLs. Add a Resource Overview with asset and stock figures and one Needs attention list; each figure opens its records. No migration.
- **R2 — Inventory alerts, requests and reservations** (inventory phase 5):
  - Stock conditions (reorder, critical, out, expiring, expired) go to Needs you and notifications, with the existing acknowledge and snooze.
  - A condition resolves itself when stock is received, and keeps its history.
  - Stock requests are approved through Workflow Studio.
  - Approved requests reserve stock.
  - Additive migration.
- **R3 — Deeper links:**
  - On the asset page: what its consumables cost, how often they are replaced, and the cost of ownership where the data exists.
  - An optional shared supplier link on assets, alongside the existing supplier text.
  - At joining: reserve equipment and issue consumables to a starter.
  - Additive migration. Backfill of supplier links from existing text approved by the owner on 2026-12-19 ("in R3 link them").
  - Released in two parts: R3a v0.198.0 (cost of ownership, supplier link); R3b (starters).
- **R4 — Asset maintenance:** maintenance records with cost, schedules, and overdue or upcoming alerts. Additive migration. Released as v0.200.0.
- **R5 — Reports** (inventory phase 7; released as v0.201.0: Resource spending, which also gives cost of ownership, and Stock consumption by item or recipient):
  - inventory reports;
  - consumption by department and by asset;
  - resource expenditure split into acquisition, maintenance and consumables;
  - cost of ownership.
  - Excel and PDF in the shared style.
- **R6 — Polish** (inventory phase 8; released as v0.202.0: quick actions and palette; gallery, drafts and the restore drill are covered by existing features, see its notes):
  - a gallery view for both registers;
  - quick actions;
  - keyboard and phone layouts;
  - saved drafts;
  - a restore drill and a full regression run.

Rules for every phase: migrations only add; existing records are never rewritten without asking; every report has Download Excel; every setting has a menu link and one editor.
