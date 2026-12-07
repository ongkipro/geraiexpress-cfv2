# TASK-726 — codex R1–R6 (summary)

- R1 (REQUEST CHANGES): P2 a late area geocode could re-zoom the map after a GPS pin and leave a stale centre for
  `Hapus titik`; P2 a coordinate error opened the fold without moving focus to the field; P3 the disclosure stayed
  "open" under an error and pointed `aria-controls` at a missing panel; P3 the test did not prove the map moved.
- R2 (REQUEST CHANGES): P2 an error present at mount (or repeated) did not open the fold; P2 pin → `Hapus titik`
  before the answer let the late answer through; P3 test checked only the zoom, used a fixed wait; P3 error ids not
  unique per picker.
- R3 (REQUEST CHANGES): P2 a manual zoom did not cancel the pending lookup; P3 300 ms wait after the late answer.
- R4 (REQUEST CHANGES): P2 a GPS fix or map search in progress did not cancel the lookup until it applied.
- R5 (REQUEST CHANGES): P2 the search answer was released on a timer, so a slow runner could miss a wrong move.
- R6: APPROVE (no P1/P2 open).

Dispositions: `DISPOSITION.md`.
