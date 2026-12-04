# TASK-720 R3 — codex (diff-only)

**P3 — [apps/web-app/src/components/ui/dialog.tsx:55](apps/web-app/src/components/ui/dialog.tsx:55).** Ambang `> 80` bikin dialog tinggi kembali terpotong saat keyboard accessory bar mengurangi tinggi visual viewport kurang dari 81 px. Contoh: layout 375 px, area terlihat 315 px, tanpa pan. Dialog yang mencapai batas `88dvh` berakhir di y=352,5 px, sehingga 37,5 px bagian bawah, termasuk tombol footer, bisa tertutup. Sebelum diff ini, kondisi tersebut masih memicu penyesuaian.

Tiga reproduksi R2 tertangani. Untuk kasus pan penuh di e2e, hitungan lama menghasilkan `0`, sedangkan hitungan baru menghasilkan `464`. Batas tinggi palette sudah mengurangi safe area yang dipakai untuk posisi atas, dan `pinch-zoom` mengizinkan pinch tanpa mengizinkan pan satu jari. Review ini hanya dari diff; e2e tidak saya jalankan.

REQUEST CHANGES
