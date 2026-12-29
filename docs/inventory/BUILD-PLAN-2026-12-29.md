# Assets and supplies: build plan

29 December 2026. Written against v0.283.0. **Nothing here is built or approved yet.**
Design: `docs/mockups/resources-flow-2026-12-29/v7/resources-flow-v7.html`.

## Rules for every step

- Extend the screens you have. No second screen for the same job, and no change to the side menu.
- Each fact is stored once. Pages and reports read the same record.
- Only add to the database. Existing records are never changed or guessed.
- Registers, who manages them, and who may see costs stay as they are.
- New behaviour is a setting. Until you choose, a kind of item works as it does today.
- Each step is its own release: tested, tried on staging at computer and phone sizes, then offered to you.

## The steps

| Step | What you get | Size |
|---|---|---|
| **Stage 1: stop losing information** | | |
| 1. Keep every move | Each asset shows where it has been | Small |
| 2. Quick count | Pens and paper counted in one short list | Medium |
| **Stage 2: who has what, and where** | | |
| 3. Where things are | Register by place, person or department; last seen | Medium |
| 4. The counter | Equipment and supplies given out together | Large |
| 5. Who uses the most | By machine, person and department | Small |
| **Stage 3: how long things last and what to order** | | |
| 6. No longer used, and lifetimes | Why things are changed, and how fast | Medium |
| 7. Suggested order amounts | How much to order, from real use | Medium |
| 8. On order and receiving | See what is coming; receive it all at once | Large |
| **Stage 4: complete records, less typing** | | |
| 9. Full record and complete reports | Costs, missing details, report completeness | Medium |
| 10. Several at once | Add a list, paste a spreadsheet, change many | Medium |
| 11. Cover and kits | Cover when someone is away; starter kits | Small |

## Each step in detail

### 1. Keep every move
- **Today:** changing an asset's place replaces the old one. The log only says "Updated asset".
- **Extend:** the asset page (`/assets/[id]`).
- **Add:** one new table of place changes: asset, from, to, when, who. It is filled by the database itself, so every screen that moves an asset is covered, including any added later. The current place stays where it is now.
- **Shows:** "Where it has been" joins these moves with the record of who held it, which the app already keeps.
- **Take care:** joining two places into one must not look like a move, and must carry the history across.
- **Limit:** moves made before this release cannot be recovered. The page starts from what is known.
- **Done when:** a move from each screen that can move an asset appears once, with the right places and date.

### 2. Quick count
- **Today:** stocktakes work, but take several steps for a cupboard of pens.
- **Extend:** Stocktakes and the stock category settings.
- **Add:** a choice on each stock category: *Staff just take it* or *Record who gets it*. Left empty, it works as today. Children follow their parent.
- **How it works:** type what is left and save. It uses the existing stocktake record. For "staff just take it", the difference is recorded as **used**, not as a loss, so reports can count it.
- **Approval:** one person can save a "staff just take it" count (see decision 1). Other stock keeps the full stocktake.
- **Done when:** 40 counted, 50 received and 30 left shows 60 used, and toner still needs a printer.

### 3. Where things are
- **Extend:** the asset register and Verification.
- **Add:** show by list, place, person or department; "Not seen for 6 months"; and a small table of sightings: asset, when, who, where.
- **Seen counts from:** a verification, giving out, taking back, a move, or **I have seen it**. Only the last needs a new entry; the others already have their own record.
- **Check a place:** scan or tick what is there. A larger, formal verification stays as it is.
- **Needs:** step 1.
- **Done when:** the groups add up to the register total, and each person sees only their registers.

### 4. The counter
- **Today:** Quick issue handles supplies only. Equipment is handed out elsewhere.
- **Extend:** Quick issue (`/assets/inventory/quick`).
- **Add:** equipment on the same ticket, using the app's existing assignment steps; take back; give out from a staff request; and "Why so soon?" when something is needed much earlier than usual.
- **Stored:** the reason goes in the reason field each stock line already has.
- **Undo:** supplies can be undone today, equipment can only be taken back. One Undo for both is new work.
- **Take care:** a mixed ticket saves completely or not at all. A person who manages only one register can only give out from that one.
- **Done when:** a laptop and a mouse go out in one go and show on the person, the asset and the stock movements, and one Undo reverses both.

### 5. Who uses the most
- **Extend:** the existing stock consumption report, the asset page and the person's assets page.
- **Add:** most costly or most often; how often; equipment changed by department; links between people, machines and items.
- **Stored:** nothing new.
- **Done when:** totals match the stock movements for the same dates.

### 6. No longer used, and lifetimes
- **Today:** retired, lost or stolen with a date and a typed note. The date and note are only in the log.
- **Extend:** the dispose form and asset reports.
- **Add:** a short list of reasons, what happened to it, and money received, saved on a proper record. Past retirements stay in the log and are read from there where the date is clear.
- **Shows:** how long each kind lasts, which department changes it fastest, why, and what is likely next.
- **Take care:** lost and stolen items are left out of averages. An average needs at least 3 items. Assets with no start date are counted on screen, not guessed.
- **Keep:** the separate permission to retire an asset, and putting one back in use.

### 7. Suggested order amounts
- **Today:** reorder levels are typed by hand and the suggestion comes from them.
- **Extend:** the low stock list and Reorder.
- **Add:** a suggested amount from real use, delivery time and what is left, with the sum shown. Your typed levels still win where you set them.
- **Take care:** if the count is old, it asks for a quick count first. Unusual months are pointed out, not hidden.
- **Needs:** step 2.

### 8. On order and receiving
- **Today:** Reorder starts a requisition with the items as text, so the app cannot tell what is on the way.
- **Extend:** the existing requisition and its approval, and Receive.
- **Add:** order lines linked to the items; "on order" on stock; receive a full or part delivery, supplies and equipment together.
- **Keep:** the second-person check on new assets.
- **Needs:** step 7, and the Requisition type switched on in Registry.

### 9. Full record and complete reports
- **Today:** cost, supplier, warranty, repairs, service dates and papers are stored, on separate parts of the asset page.
- **Extend:** the asset page, Overview and Resources reports.
- **Add:** a clear cost card, a "replacing may be cheaper" note, which details each kind must have, one page to fill in missing details, and how complete each report is.
- **Stored:** only the "must have" choice. Everything else exists.
- **Left out:** depreciation and current value, until your accountant sets the policy.

### 10. Several at once
- **Today:** up to 100 assets of one model at once. New stock items are added one at a time. The place of many assets cannot be changed in one go.
- **Extend:** Receive, new stock item, and the asset register.
- **Add:** a list of different things in one go, paste from a spreadsheet with a check before saving, and change place, department or condition for many.
- **Take care:** nothing is saved until the preview is accepted. Assets a person holds keep their place.
- **Needs:** step 1, so bulk moves are kept.

### 11. Cover and kits
- **Extend:** Who manages what, and the counter.
- **Add:** cover until a date, a warning when the only manager is leaving, and starter kits.
- **Stored:** cover uses the end dates that access already has. Kits need one small new table.
- **Needs:** step 4 for kits.

## Decisions needed

| | Question | I suggest |
|---|---|---|
| 1 | Can one person save a count of pens and paper? | Yes. Costly items keep the approval step |
| 2 | How do releases reach your live app? | I publish each one; you press Install |
| 3 | Which details must each kind have? (step 9) | Supplier and cost for all; serial number and warranty for computers, phones and printers |
| 4 | Can the typed retirement reason become a short list with a note? (step 6) | Yes: Too old, Damaged, Too slow, Lost, Stolen, Other |
| 5 | Do staff have cards with a barcode? (step 4) | If not, type the name or staff number |

Only decision 2 affects step 1. Decision 1 is needed before step 2. The rest can wait.

## Checks for every release

1. Tests for the new rule, plus the full existing test run.
2. Before and after counts, to show no existing record changed.
3. Browser tests on staging at computer and phone sizes, as someone who manages everything and someone who manages one register.
4. A check that costs stay hidden from people who only have View.
5. Work starts from the latest release in a separate copy, so the unfinished edits in the main folder are not touched.

## Not checked yet

- How many live assets have no start date, cost or supplier. This affects steps 6 and 9.
- Whether a newer release takes the next version number first. It is checked before each release.
- How quickly grouped lists open with your real number of assets.
