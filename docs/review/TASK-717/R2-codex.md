# TASK-717 — codex R2 (diff-attached review, 2026-12-03)

CHANGES REQUIRED

- **R1 — P2 — [daftar/page.tsx:95](/home/ongki/Projects/.worktrees/geraiexpress-cfv2/task-717/apps/web-app/src/routes/daftar/page.tsx:95).** Jika area Mengantar tidak punya kode pos dan kolom dibiarkan kosong, form mengirim `null`. Ini mempertahankan perilaku lama, tetapi TASK-717 mensyaratkan lima digit sebelum submit. Validasi nilai akhir yang akan dikirim, atau catat pengecualian ini secara eksplisit di kontrak dan uji kedua jalur.
- **R2-01 — P2 — [daftar/page.tsx:82](/home/ongki/Projects/.worktrees/geraiexpress-cfv2/task-717/apps/web-app/src/routes/daftar/page.tsx:82).** Jika prefill pengajuan lama terlambat tiba setelah pengguna memilih kelurahan baru tanpa kode pos, `setArea` mempertahankan kelurahan baru tetapi `setPostalCode` mengisi kode pos pengajuan lama. Submit lalu mengirim pasangan yang salah. Terapkan prefill area dan kode pos sebagai satu update, hanya jika pengguna belum mengedit pilihan wilayah.

Retry menyambungkan pesan error ke input dan mengembalikan fokus ke input; dari diff saya tidak menemukan jalur stale result atau double-fetch baru. Disposisi R3 sesuai DEC-250: yang dilarang adalah scroll halaman. R4 menguji tombol tetap terkunci setelah consent sampai kelurahan dipilih. Review statis; browser tidak bisa dijalankan di sesi ini.
