# Governance: performance and security assessments

Measured on 13 December 2026 on the shared build host, against a throwaway Postgres 16.

## Performance

`scripts/governance/benchmark.ts`, 1,000 fictional people and 200 open requests:

| Work | Median | Slowest |
|---|---|---|
| Load the whole organisation | 26 ms | 31 ms |
| Submit: choose officers and start | 41 ms | 92 ms |
| Sign one stage | 58 ms | 173 ms |
| One officer's waiting list | 2 ms | 7 ms |
| Everyone's waiting list | 8 ms | 10 ms |
| Review a chart move, every route before and after | 113 ms | 161 ms |
| Recheck every open request (15-minute job) | 7.1 s | 7.2 s |

Measured again on 27 December 2026 for v0.272.0, same size: starting a request 45 ms, signing 54 ms, a waiting list 2 ms, a chart move 220 ms and the 15-minute recheck 7.9 s. New work: stuck or late requests 3 ms, Needs you 4 ms, reminders and warnings 21 ms.

On an anonymised copy of the live data (24 employees), comparing all 56 routes takes about 0.5 s and the migrations about 1 s.

- The organisation is read in one batch of queries, then everything is worked out in memory. Queries do not grow with the number of people.
- Nothing about authority is cached between requests.
- The recheck job reads the organisation again for each open request, inside that request's own lock. That is deliberate: no decision rests on an earlier read. At 36 ms each it is the first thing to batch if an organisation ever has thousands open.
- No new container, service or chart library.

The type check needs close to its 6 GB limit, because of the number of tables. `src/lib/db-or-default.ts` explains the one pattern that must not come back.

## Security

| Risk | Control | Checked by |
|---|---|---|
| A hidden or forged button | Every server action checks the session, the permission and the organisation itself | Read through action by action; browser test as an ordinary employee |
| Signing with authority that has ended | Availability, account and authority are read again inside the lock when someone signs | Database tests: expired, revoked, on leave, disabled |
| Two people signing at once | Advisory lock, revision number, and one decision per task | Database test |
| Approving your own request | The subject never qualifies, by any route: stage, cover, group, pool or by hand | Unit and database tests |
| Giving yourself power | Nobody can give themselves a signing authority, directly, by position or by group; officers cannot pass on their own unless it allows that | Database tests for position and passing on; direct and group by code read |
| Cover wider than its source | The power used is the overlap of the cover and the officer's own authority, worked out when it is used | Unit tests |
| Altered history | A database trigger refuses changes to signatures; rules and authorities end rather than change | Database test |
| Another organisation's data | Every query is scoped to the session's organisation | Database test |
| Medical documents | Open only to officers who approve, recommend, review, verify, certify or process. Not to those who acknowledge or advise. Access ends when a task moves on | Code read |
| Two engines on one request | Each request records its engine; each engine refuses the other's | Database and browser tests |
| Switching without care | Publish permission, reason, recent two-step check, a fresh comparison, audit | Database and browser tests |

### Accepted, and worth knowing

- **Leave managers** can give a stage to any eligible officer by hand, themselves included, except on their own request. The reason and their name are recorded. This matches their power today.
- **System administrators** hold all four governance permissions. Share them between two people if one should not both write and publish a workflow.
- If two-step verification is switched off for the organisation, the switch does not ask for it either.
- This was a review by the author of the code, not an independent one.
