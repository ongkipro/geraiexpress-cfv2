# TASK-717 — codex R3 (diff-attached review, 2026-12-03)

CHANGES REQUIRED

- **R3-01 · P2 · [apps/web-app/src/routes/daftar/page.tsx:83](/home/ongki/Projects/.worktrees/geraiexpress-cfv2/task-717/apps/web-app/src/routes/daftar/page.tsx:83)** — Prefill memakai kode pos dari pengajuan lama sebagai `area.postalCode`. Jika Dago punya kode Mengantar `40135` tetapi pengajuan yang ditolak menyimpan override `12345`, mengosongkan kolom saat mengajukan ulang tetap mengirim `12345`. **Fix:** Ambil kode bawaan Mengantar untuk `areaId` saat prefill dan simpan kode dari pengajuan lama hanya sebagai nilai input. Terapkan hasil lookup dengan guard `areaTouched` yang sama.

Dari diff, guard melindungi pilihan yang lebih baru, validasi menolak input yang bukan 5 digit, dan assertion cancel menerima `[200, 200]` maupun `[200, 409]` sambil tetap mewajibkan tepat satu DELETE. Tes tidak dijalankan karena shell sandbox gagal mulai.
