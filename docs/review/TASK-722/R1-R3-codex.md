# TASK-722 — codex R1–R3 (summary)

- R1 (REQUEST CHANGES): P2 an optional sender could no longer keep only a kode pos (and emptying a saved postal-only
  code closed the input); P2 the field's ✕ in the kelurahan list dropped the kecamatan; P3 `Ubah kode pos` lost
  keyboard focus; P3 the way back from the kelurahan list was not announced or reachable by screen readers.
- R2 (REQUEST CHANGES): confirmed the R1 fixes; P2 clearing an unfinished area search wiped a separately typed kode
  pos; P3 tests did not prove the input stays open once typed into, nor the list's back button.
- R3 (REQUEST CHANGES, P3 only): confirmed the R2 fix; P3 the back-button test used `dispatchEvent` instead of role and
  keyboard; P3 the ✕ test did not assert the field emptied.

Dispositions: `DISPOSITION.md`.
