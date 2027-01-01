# TASK-912: one gerai with very many parcels, measured 2027-01-02

Where: local workerd (the engine of Cloudflare, not its machines), development server, synthetic data. Cloudflare was not measured.
Shape: 300,000 parcels over 90 days, one receipt and four courier events each, 5 % still on the way. Milliseconds, middle of three runs.

Repeat: in `apps/worker`, `GX_LOAD=300000 pnpm exec vitest run test/load --disable-console-intercept`; with `GX_LOAD_BARE=1` without the indexes
of tenant `0031`. The line starts with `BEBAN`. `test/load/scan.test.ts` runs in every CI run and needs no variable.

| Step | Without indexes | With `0031` |
|---|---:|---:|
| Create a parcel (quote, INV, parties) | 1,761 | 59 |
| Issue a resi (paid, mock Mengantar) | 2,313 | 25 |
| Read 50 parcels at Mengantar (mock) and store them | 29,818 | 97 |
| Kiriman, first page with tab counts | 659 | 395 |
| Kiriman, search by name | 615 | 392 |
| Kiriman, search by resi | 682 | 398 |
| Beranda owner, 30 days | 3,881 | 1,658 |
| Beranda cashier | 1,023 | 734 |
| Keuangan, 30 days | 707 | 516 |
| Menu badge | 123 | 2 |
| Daily totals | 220 | 4 |
| Health | 183 | 5 |
| Database | 728 MB | 803 MB |

With 30,000 parcels and the indexes every step is below 160 ms. Withdrawn: the first figure for issuing (265 to 3 ms), measured on unpaid and repeated calls.

## Limits that are ours or Cloudflare's

- Issuing: 20 per minute per gerai at the counter, 15 per minute in Paket Massal (200 rows per file). That is 9,000 to 12,000 resi in 10 hours for one gerai.
- Printing: 50 labels per file.
- Storage: 10 GB per gerai (Cloudflare, read 2027-01-02). At the measured 2.7 KB per parcel that is some 3.7 million parcels; real rows are larger, ADR-0006 plans with 5 KB.
- Backup: 22 s of CPU for 100,000 parcels against 30 s by default (`docs/runbooks/backups-and-restore.md`).

## Not known yet

- What Mengantar allows per minute and per day.
- The same load on staging, and many gerai at the same time.
