# TASK-717 — codex R1 (diff-attached review, 2026-12-03)

Reviewer: codex via `ai-ask` (different model family). Its sandbox could not open local files, so it reviewed the attached diff only.

**CHANGES REQUIRED**

Paduka Ongki, review ini berdasarkan diff terlampir. Sandbox gagal membuka file lokal, jadi saya belum bisa memeriksa implementasi lengkap picker atau menjalankan E2E.

- **R1 · P2 · `apps/web-app/src/routes/daftar/page.tsx:95`** — Kode pos kosong lolos validasi. Hapus kode pos dari wilayah yang sudah dipilih, lalu submit: guard dilewati dan payload mengirim `null`. Validasi dengan `/^\d{5}$/` tanpa pengecualian untuk string kosong. Tambahkan kasus E2E untuk kode kosong dan pastikan kode valid yang diedit ikut terkirim.
- **R2 · P2 · `apps/web-app/src/components/area-picker.tsx:618`** — Jalur error yang terlihat hanya menampilkan pesan. Saat pencarian `coblong` gagal sementara, pengguna kehilangan tombol **Coba lagi** dari form lama. Sediakan retry untuk query yang sama tanpa mengubah input, dan uji respons gagal lalu sukses.
- **R3 · P3 · `e2e/auth-stage.spec.ts:165`** — Cek DEC-250 dilakukan sebelum baris Kelurahan dan Kode pos muncul. Form bisa lolos tes meski tombol submit keluar dari viewport setelah wilayah dipilih. Ulangi cek fit pada 1366×768 setelah area terpilih dan kode pos terisi.
- **R4 · P3 · `e2e/auth-stage.spec.ts:175`** — Cek tombol disabled dilakukan saat beberapa syarat lain juga belum terpenuhi, jadi tidak membuktikan bahwa area wajib dipilih. Lengkapi alamat dan consent, pilih kecamatan dengan beberapa kelurahan, lalu pastikan submit tetap terkunci sampai kelurahan dipilih. Tambahkan kasus pengajuan ditolak yang memuat ulang area dan kode pos tersimpan tanpa memilih ulang.
