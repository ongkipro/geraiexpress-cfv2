# TASK-729 — codex review and disposition

Reviewer: codex (`ai-ask codex`, diff-only, no browsers). Implementer ran typecheck, lint, the dispatch unit test, the
kasir-related specs on Chromium 390/768/1280 (and WebKit iPhone where matched), re-shot `/kasir` at 390/768/1280, and
the full suite before commit.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 `Hitung Ulang` / `Coba Lagi` could send while the request is incomplete | Fixed: both exist only when `ready`. |
| R1 | | P2 the missing list could disagree with `ready` (e.g. an invalid `tujuan` id) | Fixed: `useQuoteForm.missing` is computed from the same rules and `ready = missing.length === 0`; the stale notice names what is missing. |
| R1 | | P3 `Terakhir dipakai` is wrong (list is by `updated_at`) and followed the typed query | Fixed: `Kontak terbaru` / `Hasil pencarian`, from the query the shown rows answer. |
| R1 | | P3 the scan box could shrink and clip its hint | Fixed: the form keeps a minimum width so the tool row wraps. |
| R2 | REQUEST CHANGES | P2 the return-address copy named the wrong location | Fixed against Mengantar 2.0.8 "Pickup address validation": pickup and return must both be on Java; the unit test checks the copy. |
| R2 | | P2 an old quote error hid what is missing | Fixed: the error shows only while `ready`; otherwise the panel lists what to complete. |
| R2 | | P3 minimum width over the content at 320 px / 125 % text | Fixed: `min(15rem, 100%)`. |
| R2 | | P3 the preview lost "ongkir tidak dicetak" for `Privasi Penerima COD` | Fixed: the preview line says it. |
| R3 | REQUEST CHANGES | P3 a first quote still loading hid the missing list after the form was emptied | Fixed: the loading state shows only while `ready`. |
| R4 | APPROVE | — | No new findings. |
