# People lifecycle: technical notes

The assessment, what was reused, limits and going back, step by step: [ASSESSMENT-AND-PLAN.md](ASSESSMENT-AND-PLAN.md).

## Shape

- **Facts stay in their module.** `src/core/lifecycle/get-employee-readiness.ts` asks each module about one person. A module joins by adding one provider.
- **One task engine.** Templates are rows; a case copies them when it opens (`employee-lifecycle-cases.ts`). Conditions are lists of ids in `onlyWhen`, read by `lifecycle-task-conditions.ts`. No code is ever stored or run.
- **Everybody at once.** `get-lifecycle-overview.ts` uses bulk loaders. The page, report, print and download share `get-lifecycle-overview-page.ts`.
- **Documents.** `lifecycle-document-content.ts` builds content from records; `lifecycle-documents.ts` numbers, stores, cancels and checks reading.

## Speed

Measured 13 December 2026 on a development server with 304 made-up people, 20 joining and 15 leaving:

| Leave process | Page |
| --- | --- |
| Governance engine, no workflow published | about 0.3 s |
| Older process | 1.2 to 2.5 s |

With the older process nearly all of it is asking about leave for the 20 joiners, five at a time. The number of other queries does not grow with the number of people.

## Security

- Every page and action checks `people.manage` on the server; the report also needs report access.
- Document access is checked by itself, not through the task or the person's page.
- Issuing, cancelling, publishing and every task change is in the activity log.

## Putting it live

Needs the owner's approval. Take a backup, then deploy as usual; migrations run at start and only add. No case, task, document or message is created for existing people. To go back, read "Going back" under each step first.
