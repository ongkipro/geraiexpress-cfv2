# TASK-912: disposition of the independent review

Range: tenant migration `0031`, control migration `0038`, `ISSUED_WHERE`, and the two tests in `apps/worker/test/load/`.
Implementer: Claude. Reviewer: Gemini Neon High through `ai-ask review claude`.

| Finding (R1, REQUEST_CHANGES) | Answer |
|---|---|
| 1. `(dispatch_state, issued_at)` made the menu badge slower | Fixed: `shipments_issued(issued_at)` for periods, `shipments_dispatch(dispatch_state, provider_status)` for the badge; `ISSUED_WHERE` keeps `dispatch_state` off the planner with `+`. Badge 123 to 2 ms. |
| 2. The scan test missed scans over an index, and steps | Fixed: any `SCAN` of five tables counts, except over `shipments_poll`; payment, found resi, webhook, badge and a period are covered; a dropped index must be reported. Not so: SQLite prints an alias as `SCAN s`, which the first version did match. |
| 3. Issuing was measured on unpaid and repeated calls | Right, and the number is withdrawn. Each parcel is now paid and issued once, with its status checked. |
| 4. Redundant or unproven indexes | `slug` is UNIQUE; the journal and D1 indexes are partial; `shipments_poll` and `shipments_bulk` added. Kept whole: `UPPER(awb_number)`, because SQLite does not derive `awb_number IS NOT NULL` from it, so a partial one would never be used. |
| 5. Scans left | `pollCandidates` has its own partial index. Accepted: counts of a whole period (Kiriman tabs, Beranda, Keuangan) read that period, and the claim count reads all parcels; 0.4 to 1.7 s with 300,000 parcels. |
| 6. Migration safety | `IF NOT EXISTS` on D1. Accepted: one synchronous build, as production has 15 gerai with few parcels; roll-forward only, as with every tenant schema. |
| 7. Spec drift | Fixed. |

R2 (REQUEST_CHANGES, one finding): every R1 answer on the migrations was accepted. The scan test did not explain statements on
`shipment_events` and `quote_snapshots` alone, nor aliases other than `s` and `j`. Fixed as proposed: both tables are included and the
aliases are read from each statement; the test still passes, so no such scan was hiding.
