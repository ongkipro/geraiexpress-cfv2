# TASK-723 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only, no browsers). Implementer ran typecheck, lint, `pnpm check`, the full
Playwright suite on 390/768/1280, a phone scan of every Gerai page at 390 px, and a mutation of the list search row.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 owner operational warning lost on phones | Fixed: `useOpsStatus` (one request, owner only, disabled for a Kasir) feeds the desktop icon and the phone account-menu row (label, warning icon, count); the avatar dot shows for unread notifications or a `setup`/`problem` status. |
| R1 | | P2 breakpoints at `sm` instead of the < 768 px phone boundary | Fixed: `max-md:basis-full` on the search form, `md:truncate` on MetricCard. |
| R1 | | P3 no screen-reader meaning for the dot and badges | Fixed: sr-only badge text (`N belum dibaca`, `N perlu ditindaklanjuti`); the avatar name adds `ada yang perlu dilihat`. |
| R1 | | P3 spec contradictions | Fixed: visual 07 header row, visual 08 calendar/apply rows, visual 10 scope (Gerai workspace; console later). |
| R1 | | P3 e2e did not lock the header nor the Kasir | Fixed: asserts exactly menu / search / avatar plus the full title; a Kasir phone context sees `Notifikasi`, no status row, no `/api/app/status` request. |
| R2 | REQUEST CHANGES | P2 phone title truncated at 360 px, Ukuran Teks 125% | Fixed: below `md` the title wraps to two lines (`line-clamp-2`, `break-words`); e2e checks `Pickup & Surat Jalan` at 360 px with a 20 px root. |
| R2 | | P3 owner test passed without the warning | Fixed: e2e routes `/api/app/status` to a `problem` answer and asserts the avatar name, the menu row with its count, and exactly one request. |
| R2 | | P3 avatar name changed on desktop | Fixed: the name is sr-only text; the attention part is `md:hidden`, so desktop stays `Menu akun`. |
| R2 | | P3 visual 08 §1.5 still maps phones to `Drawer` | Fixed: marked phone mapping valid until TASK-724 and wrote the TASK-724 mapping. |
| R2 | | P3 `operational-status.tsx` missing from allowed paths | Fixed in TASKS.md. |
| R3 | APPROVE | Confirmed the five R2 fixes. P3 the kiriman detail no longer offers a header scan shortcut | Accepted by design (DEC-260 §1.6): scanning lives on `/kasir` (one tap from the bottom bar) and the sidebar quick actions; no change. |
