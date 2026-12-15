# Academy infrastructure review, 15 December 2026

## Read-only baseline

Azure Monitor returned 168 hourly buckets for the Academy PostgreSQL server, from 8 December at 14:00 UTC through 15 December at 14:00 UTC. These are server-level measures. Query Store capture was off. No statement text, user rows or database credentials were collected.

| Measure | Mean of hourly averages | Highest observation |
| --- | ---: | ---: |
| CPU | 8.75% | 67.07% |
| Memory | 54.95% | 95.90% |
| Allocated storage used | 13.23% | 13.23% |
| Active connections | 14.67 | 19 |
| I/O operations per second | 0.41 | 9 |

Three hours included memory samples above 90%. The largest corresponding hourly average was 59.84%. Inspect sustained memory pressure and connection growth before any capacity change. These aggregates do not attribute a spike to an endpoint.

Azure Cost Management reported USD 7.1397 of December month-to-date pretax usage across the Academy core and managed environment resource groups. The warm Functions baseline accounted for USD 3.0753, static IPv4 for USD 1.7300 and idle Container Apps CPU and memory for USD 1.5328. PostgreSQL compute and data storage were on zero-cost meters in this snapshot. Usage can post late. The sum excludes Vercel, retained storage outside Azure and costs outside those groups. The USD 25 budget is an alert threshold.

Preserve the warm email listener, API replica, pool size, private database network and exam schedule. The [cutover record](azure-core-status.md) documents the cold-start impact. The changes below target request volume, private data transfer and future capacity needs. They do not change billing settings or establish a dollar saving.

## Application behavior and acceptance

- The dashboard reuses the authorized enrollment version, localized outline and item facts already loaded for Today. The dashboard read test counts eight calls for one or four courses with no school lookup, under one page per fact table. It excludes authentication, tasks, announcements, results and certificates. The previous full overview added eight reads per course plus exam activity and any required membership check. A failed optional fact read retains the per-course fallback.
- Course results load original outlines only for versions with eligible records. Inspect the PostgREST projection for the case-sensitive score visibility key and check legacy release modes before promotion. Grade snapshots and answer keys do not belong in the result listing. Historical membership is checked on the recorded school.
- Session and actor memoization lasts one React server render. Recheck revocation on the next request. Pending Studio reviews skip hidden polls and refresh on return. Keep the edit lock while the review is pending.
- Compare calls and returned bytes on the same synthetic accounts before and after a separately approved deployment. Include an empty library, several courses, a suspended school, archived versions, draft feedback, a resumed exam and long history. Record error rates and p95 request time. Never log invitation links, session cookies, submissions or keys.
- Confirm browser referrer, indexing and cache headers on an invitation and its login return path. Check edge and access-log redaction separately because the initial invitation path still contains the token. Test delivery and wrong-account rejection with disposable accounts following the [invitation release instructions](invitation-email.md).

This application change adds no migration. Keep migration 76, Functions configuration, production testing and promotion as separate release steps. If a comparison regresses, roll back the web change to a compatible build while retaining the existing SQL grants and release checks.
