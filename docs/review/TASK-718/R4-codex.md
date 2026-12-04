**CHANGES REQUIRED**

1. **P3 — `apps/worker/src/do/gerai-vault/index.ts:1120` — Rotasi key bisa menghapus diagnostik provider dari jurnal.** Jika Mengantar mengembalikan replay `400 pickup.time_id is invalid` saat key berotasi, cabang `catch` sudah menyiapkan `HTTP_400 pickup.time_id is invalid` untuk jurnal. Pengecekan versi kemudian menimpa alasannya dengan `key rotated during dispatch`. Status rekonsiliasi tetap benar, tetapi support kehilangan respons provider. Pertahankan detail jika outcome sudah `ambiguous`; jika perlu mencatat rotasi juga, tambahkan catatannya tanpa menimpa detail.

Paduka Ongki, temuan R3 sudah tertutup di diff: `shipments.dispatch_error` memakai pesan Indonesia tetap, dan tes replay tanpa `code` memeriksa isi shipment detail serta jurnal. Review ini berdasarkan diff dan konteks terlampir. Shell gagal start dan konektor GitHub mengembalikan HTTP 401, jadi saya belum bisa memeriksa checkout atau mengulang `pnpm check`.
