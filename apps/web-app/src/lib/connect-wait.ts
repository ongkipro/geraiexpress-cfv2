/** Why the Mengantar account is not connected yet, as the server says it (`connectWait`). One wording for the
 *  registration status page and Pengaturan › Mengantar; unknown values read as `support`. */
const TEXT = {
  retrying: "Akun Mengantar gerai sedang dihubungkan; sistem mencoba ulang otomatis beberapa kali sehari. Bila belum terhubung dalam satu jam, hubungi bantuan@geraiexpress.com.",
  daily_limit: "Kuota pendaftaran akun Mengantar hari ini sudah habis. Akun gerai dihubungkan otomatis setelah pukul 00.00 WIB; tidak ada yang perlu Anda ulangi.",
  platform: "Sambungan GeraiExpress ke Mengantar sedang bermasalah, jadi akun gerai belum bisa dibuat. Data Anda tidak perlu diubah; akun dihubungkan otomatis setelah tim kami memperbaikinya.",
  name: "Mengantar menolak nama gerai. Ubah ke nama yang lebih sederhana di Pengaturan › Profil Gerai, lalu simpan; sistem mencoba lagi otomatis.",
  support: "Akun Mengantar belum bisa dibuat dengan data yang dikirim. Hubungi bantuan@geraiexpress.com agar tim kami membantu; pengiriman belum bisa dibuat.",
}
export type ConnectWait = keyof typeof TEXT
export const connectWaitText = (w: ConnectWait): string => TEXT[w] ?? TEXT.support
