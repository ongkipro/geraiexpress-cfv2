import { useState } from "react"
import { Link, useParams } from "@tanstack/react-router"
import { ArrowLeftIcon, PercentIcon, PlugZapIcon, SlidersHorizontalIcon, TicketIcon } from "lucide-react"
import { CourierLogo } from "@shared/components/admin/courier-logo"
import { DataTableShell } from "@shared/components/admin/data-table"
import { EmptyState, ErrorState, LoadingState, PageHeader, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { formatDate, ONBOARDING_LABEL, RecheckButton, TARIK_HINT, returnRateText, type ReturnRate } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { useApi } from "../../lib/use-api"

interface DiscountRule {
  service_code: string
  courier_code?: string
  display_name: string
  courier_name: string
  service_class: "regular" | "cargo"
  assigned_bps: number
  observed_bps: number | null
  verification_state: "belum_diterapkan" | "sesuai" | "selisih"
  observed_at: number | null
}

interface GeraiDetail {
  id: string
  slug: string
  name: string
  status: "active" | "suspended"
  masking_enabled: number
  masking_daily_quota: number | null
  custom_domain_enabled: number
  approved_at: number | null
  onboarding_state: string | null
  seller_id: string | null
  last_error_code: string | null
  // DEC-271: Mengantar's verification outcome for a Partner-registered seller, read daily.
  seller_kyc_status?: "unverified" | "pending" | "verified" | "rejected" | null
  seller_email_verified?: number | null
  seller_phone_verified?: number | null
  seller_active?: number | null
  seller_checked_at?: number | null
  connection: { onboardingState: string; webhookState: string; sellerId: string | null; hasKey: boolean; keyVersion: number; rotationState: "idle" | "in_flight" | "unknown"; environment: string } | null
  /** The gerai's vault could not be read for this response; `connection` is then null without meaning "not connected". */
  connectionUnavailable?: boolean
  hostnames: { hostname: string; kind: string; state: string }[]
  returns: ReturnRate
  discounts?: { summary: { total: number; sesuai: number; belum: number; selisih: number }; items: DiscountRule[] }
}

interface SyncResult { onboardingState: string; financeSync: "queued" | "skipped"; domainsChecked: number }
const syncDone = (r: SyncResult, suspended: boolean) =>
  `Sinkron selesai: keuangan ${r.financeSync === "queued" ? "dijadwalkan" : suspended ? "dilewati (gerai dibekukan)" : "dilewati (belum terhubung)"}, ${r.domainsChecked} domain diperiksa.`
const HOST_STATE: Record<string, string> = { pending: "Menunggu DNS", active: "Aktif", failed: "Gagal", moved: "DNS berubah", suspended: "Dibekukan" }
const WEBHOOK: Record<string, string> = { unconfigured: "Belum diatur", awaiting_seller_setup: "Sinkron otomatis (webhook opsional)", active: "Aktif", secret_mismatch: "Secret tidak cocok", paused: "Dijeda Mengantar" }
const ROTATION: Record<"idle" | "in_flight" | "unknown", string> = { idle: "Normal", in_flight: "Sedang berjalan", unknown: "Perlu pemeriksaan ulang" }
interface RotationResult { state: "rotated" | "unknown" | "failed"; code?: string; webhookUrlChanged?: boolean; secretKnown?: boolean; webhookSecretReset?: boolean; readBack?: boolean }
// Kept on the page (not a toast): the owner may have to act on it (new webhook URL, Secret to copy again).
function rotationMsg(r: RotationResult): { tone: "safe" | "warn" | "danger"; text: string } {
  if (r.state === "rotated") return { tone: r.webhookUrlChanged || r.webhookSecretReset ? "warn" : "safe", text: r.webhookUrlChanged ? "Kunci & Webhook Secret diganti otomatis. URL webhook gerai berubah — minta pemilik memperbarui URL webhook di Mengantar." : r.webhookSecretReset ? "Kunci diganti. Minta pemilik menyalin ulang Webhook Secret dari Mengantar." : "Kunci diganti." }
  if (r.state === "unknown") return { tone: "warn", text: "Hasil rotasi belum pasti. Sistem memeriksa kunci aktif otomatis; jangan ulangi rotasi." }
  if (r.code === "API_KEY_DISABLED" || r.code === "SELLER_DEACTIVATED") return { tone: "danger", text: `Rotasi ditolak Mengantar (${r.code}): akun seller ini dibatasi, kuncinya tidak diganti dan tidak bisa dipakai. Lihat Kode terakhir di atas untuk langkah berikutnya.` }
  return { tone: "danger", text: `Rotasi ditolak Mengantar (${r.code}). Kunci tidak diganti. ${errorHint(r.code ?? "") ?? ""}`.trim() }
}
// The check reads the active key; it cannot tell whether that key differs from the old one, so it never says "diganti".
function resolveMsg(r: RotationResult): ReturnType<typeof rotationMsg> {
  if (r.state === "rotated") return { tone: "warn", text: `Kunci aktif dibaca dari Mengantar dan disimpan. Pemeriksaan ini tidak memastikan kunci sudah berganti: jika kunci lama diduga bocor, jalankan Rotasi Kunci Seller lagi.${r.webhookSecretReset ? " Minta pemilik menyalin ulang Webhook Secret dari Mengantar." : ""}` }
  if (r.state === "unknown") return { tone: "warn", text: "Kunci aktif belum bisa dipastikan. Coba periksa lagi beberapa saat lagi; jangan ulangi rotasi." }
  return { tone: "danger", text: `Pemeriksaan kunci ditolak Mengantar (${r.code}). ${errorHint(r.code ?? "") ?? "Lihat Kode terakhir di atas untuk langkah berikutnya."}` }
}
type KeySyncResult = { state: "synced"; changed: boolean; webhookSecretReset: boolean } | { state: "restricted"; code: string } | { state: "failed"; code: string }
function keySyncMsg(r: KeySyncResult, wasRestricted: boolean): ReturnType<typeof rotationMsg> {
  if (r.state === "restricted") return { tone: "danger", text: `Mengantar masih membatasi akun seller ini (${r.code}). Hubungi tim Mengantar, lalu coba lagi setelah pembatasannya dicabut.` }
  if (r.state === "failed" && r.code === "SELLER_STATUS_UNKNOWN") return { tone: "warn", text: "Daftar seller Mengantar belum memastikan akun ini aktif, jadi pembatasannya belum dilepas. Data gerai tidak diubah; coba lagi nanti atau tanyakan status akunnya ke tim Mengantar." }
  if (r.state === "failed") return { tone: "danger", text: `Kunci belum terbaca dari Mengantar (${r.code}). Data gerai tidak diubah. ${errorHint(r.code) ?? "Coba lagi beberapa saat lagi."}` }
  const text = wasRestricted ? "Gerai terhubung kembali dengan Mengantar." : r.changed ? "Kunci terbaru dari Mengantar tersimpan." : "Kunci yang tersimpan masih sama dengan kunci aktif di Mengantar."
  return r.webhookSecretReset ? { tone: "warn", text: `${text} Minta pemilik menyalin ulang Webhook Secret dari Mengantar.` } : { tone: "safe", text }
}
const DISC_STATE: Record<DiscountRule["verification_state"], { label: string; tone: "safe" | "warn" | "danger" }> = {
  sesuai: { label: "Sesuai", tone: "safe" },
  belum_diterapkan: { label: "Belum diterapkan", tone: "warn" },
  selisih: { label: "Selisih", tone: "danger" },
}
// Partner API "What to do" (Partner docs v2.0.0, Errors), in operator words. Unknown codes fall back to the raw code.
const ERROR_HINT: Record<string, string> = {
  EMAIL_ALREADY_REGISTERED: "Email sudah punya akun Mengantar. Minta pemilik menempelkan API key sendiri.",
  PHONE_NOT_ALLOWED: "Nomor HP penanggung jawab diblokir Mengantar. Minta pemilik mengganti nomornya di Pengaturan › Mengantar, atau menghubungi Mengantar.",
  INVALID_PHONE: "Nomor HP penanggung jawab ditolak. Minta pemilik memperbaikinya di Pengaturan › Mengantar.",
  INVALID_EMAIL: "Email seller ditolak. Minta pemilik memperbaikinya di Pengaturan › Mengantar.",
  INVALID_NAME: "Nama gerai ditolak. Minta pemilik mengubahnya di Pengaturan › Profil Gerai; setelah disimpan, sistem mencoba lagi otomatis.",
  MISSING_FIELDS: "Data pendaftaran tidak lengkap. Perbaiki datanya sebelum mengulang.",
  DAILY_REGISTRATION_LIMIT: "Kuota pendaftaran harian habis. Ulangi setelah pukul 00.00 WIB.",
  RATE_LIMITED: "Batas permintaan per menit tercapai. Ulangi sebentar lagi.",
  SELLER_DEACTIVATED: "Akun seller dinonaktifkan Mengantar. Hubungi tim Mengantar; setelah dipulihkan, tekan Ambil Ulang API Key.",
  API_KEY_DISABLED: "API key seller dimatikan Mengantar. Hubungi tim Mengantar; setelah dipulihkan, tekan Ambil Ulang API Key.",
  SELLER_NOT_FOUND: "Seller tidak ditemukan di akun partner kita. Periksa Seller ID.",
  SELLER_STATUS_UNKNOWN: "Daftar seller Mengantar belum memastikan akun ini. Coba lagi nanti atau tanyakan ke tim Mengantar.",
  KEY_PROVISIONING_FAILED: "Seller sudah dibuat tetapi kunci belum terbit. Ulangi pendaftaran untuk mengambil kuncinya.",
  NOT_FOUND_ON_READBACK: "Mengantar belum membuat seller ini. Ulangi pendaftaran.",
  IP_NOT_ALLOWED: "IP server tidak ada di allowlist Mengantar. Periksa relay.",
  UNAUTHORIZED: "Partner ID atau secret ditolak. Periksa Integrasi Mengantar.",
  INVALID_TIMESTAMP: "Jam server ditolak Mengantar. Periksa sinkronisasi jam.",
}
const errorHint = (code: string) => ERROR_HINT[code] ?? (code.startsWith("relay_") ? "Ditolak relay GeraiExpress sebelum sampai ke Mengantar. Periksa relay di Sistem & Audit › Integrasi Mengantar." : null) ?? (/^HTTP_3\d\d$/.test(code) ? "Host Partner API dialihkan (redirect). Periksa origin relay di Sistem & Audit › Integrasi Mengantar." : null) ?? (code.endsWith("_DEACTIVATED") ? "Akses Partner API GeraiExpress dinonaktifkan. Jangan mengulang; hubungi tim Mengantar." : null)

const VERIFIED = (v: number | null | undefined) => (v === 1 ? "terverifikasi" : v === 0 ? "belum" : "—")
const KYC: Record<string, string> = { verified: "Terverifikasi", pending: "Ditinjau Mengantar", unverified: "Belum diverifikasi", rejected: "Ditolak" }
const pct = (bps: number | null) => (bps === null ? "—" : `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2).replace(".", ",")}%`)

/** DEC-275, spec 04 §4.6: the gerai's Mengantar ticket mirror as counts only — no messages, no amounts (audited read). */
function TicketCounts({ slug }: { slug: string }) {
  const { data, error } = useApi<{ perlu_dibalas: number; diproses: number; selesai: number }>(`/gerai/${encodeURIComponent(slug)}/tickets`)
  return (
    <SectionCard icon={TicketIcon} title="Tiket Mengantar" description="Jumlah tiket dan klaim gerai ke Mengantar (hanya baca)">
      {error ? (
        <p className="text-sm text-muted-foreground">Jumlah tiket belum dapat dibaca.</p>
      ) : (
        <dl className="grid grid-cols-3 gap-3">
          {([["Perlu Dibalas", data?.perlu_dibalas], ["Diproses", data?.diproses], ["Selesai", data?.selesai]] as const).map(([label, n]) => (
            <KV key={label} label={label}>
              <span className="text-xl font-semibold text-slate-950 tabular-nums">{typeof n === "number" ? n.toLocaleString("id-ID") : "—"}</span>
            </KV>
          ))}
        </dl>
      )}
    </SectionCard>
  )
}

export function GeraiDetailPage() {
  const { slug } = useParams({ strict: false }) as { slug: string }
  const { data, error, loading, reload } = useApi<GeraiDetail>(`/gerai/${encodeURIComponent(slug)}`)
  const [rotated, setRotated] = useState<ReturnType<typeof rotationMsg> | null>(null)
  if (loading) return <div className="flex flex-col gap-4"><PageHeader title={`Gerai ${slug}`} /><LoadingState /></div>
  if (error || !data) return <div className="flex flex-col gap-4"><PageHeader title={`Gerai ${slug}`} /><ErrorState message={error ?? "Gerai tidak ditemukan."} onRetry={reload} /></div>
  // The vault is the source the gerai app shows; the D1 mirror can lag behind it.
  const obState = data.connection?.onboardingState ?? data.onboarding_state ?? "not_connected"
  const ob = ONBOARDING_LABEL[obState] ?? ONBOARDING_LABEL.not_connected!
  const retryable = obState === "registration_pending" || obState === "registration_unknown"
  const sellerId = data.connection?.sellerId ?? data.seller_id
  const rotationState = data.connection?.rotationState ?? "idle"
  // Restricted: the same read-back reconnects the gerai once Mengantar has lifted it (a refusal changes nothing).
  const restricted = obState === "provider_restricted"
  const canSyncKey = Boolean(data.connection) && (restricted || (obState === "connected" && Boolean(sellerId))) && rotationState === "idle"
  const canRotate = Boolean(sellerId) && Boolean(data.connection?.hasKey) && rotationState === "idle"
  const needsResolve = rotationState !== "idle"
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHeader title={data.name} description={`${data.hostnames.find((h) => h.kind !== "custom")?.hostname ?? data.slug} · aktif sejak ${formatDate(data.approved_at)}`}>
        <Button variant="outline" render={<Link to="/gerai" search={{ tab: "direktori" }} />}>
          <ArrowLeftIcon aria-hidden /> Direktori
        </Button>
        {data.status === "suspended" ? <StatusBadge tone="danger">Dibekukan</StatusBadge> : <StatusBadge tone="safe">Aktif</StatusBadge>}
        {/* DEC-244: operational sync only — never touches this gerai's shipments (DEC-209). */}
        <RecheckButton label="Sinkron & Periksa Ulang" busyLabel="Menyinkronkan…" path={`/gerai/${data.slug}/sinkron`} onDone={reload} done={(d) => syncDone(d as SyncResult, data.status === "suspended")} />
      </PageHeader>
      <div className="grid gap-4 md:gap-5 lg:grid-cols-2">
        <SectionCard icon={PlugZapIcon} title="Koneksi Mengantar">
          {data.connectionUnavailable ? <p role="status" className="mb-3 rounded-lg bg-muted px-3 py-2 text-sm">Data koneksi gerai ini sedang tidak terbaca. Muat ulang beberapa saat lagi; nilai di bawah belum tentu keadaan sebenarnya.</p> : null}
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <KV label="Status akun seller"><StatusBadge tone={ob.tone}>{ob.label}</StatusBadge></KV>
            <KV label="Webhook">{WEBHOOK[data.connection?.webhookState ?? "unconfigured"]}</KV>
            <KV label="Kunci API">{data.connection?.hasKey ? `Tersimpan terenkripsi · versi ${data.connection.keyVersion}` : "Belum ada"}</KV>
            <KV label="Lingkungan">{data.connection?.environment === "production" ? "Produksi" : data.connection ? "Sandbox" : "—"}</KV>
            {sellerId ? <KV label="Seller ID Mengantar"><span className="font-mono text-xs break-all">{sellerId}</span></KV> : null}
            {data.seller_checked_at ? (
              <KV label="Verifikasi Mengantar">
                {data.seller_active === 0 ? (
                  <StatusBadge tone="danger">Dinonaktifkan Mengantar</StatusBadge>
                ) : (
                  <StatusBadge tone={data.seller_kyc_status === "verified" ? "safe" : data.seller_kyc_status === "rejected" ? "danger" : "warn"}>{KYC[data.seller_kyc_status ?? ""] ?? "Belum tersedia"}</StatusBadge>
                )}
                <span className="mt-1 block text-xs text-muted-foreground">
                  Email {VERIFIED(data.seller_email_verified)} · HP {VERIFIED(data.seller_phone_verified)} · dibaca {formatDate(data.seller_checked_at)}
                </span>
              </KV>
            ) : null}
            <KV label="Tingkat retur 30 hari terakhir"><span className="tabular-nums">{returnRateText(data.returns)}</span></KV>
            <KV label="Status rotasi kunci"><StatusBadge tone={rotationState === "idle" ? "safe" : "warn"}>{ROTATION[rotationState]}</StatusBadge></KV>
            {data.last_error_code ? <KV label="Kode terakhir"><span className="font-mono">{data.last_error_code}</span>{errorHint(data.last_error_code) ? <span className="mt-1 block text-xs text-muted-foreground">{errorHint(data.last_error_code)}</span> : null}</KV> : null}
          </dl>
          {retryable || canSyncKey || canRotate || needsResolve ? (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              {retryable ? <ReasonAction label="Ulangi pendaftaran seller" confirmLabel="Ulangi" variant="outline" path={`/gerai/${data.slug}/onboarding/retry`} onDone={reload} target={data.name} hint="Status belum pasti diperiksa ulang ke Mengantar, tidak mendaftar dua kali." /> : null}
              {canSyncKey ? <ReasonAction label="Ambil Ulang API Key" confirmLabel="Ambil Ulang" variant="outline" path={`/gerai/${data.slug}/sinkron-kunci`} silent onDone={(r) => { setRotated(keySyncMsg(r as KeySyncResult, restricted)); reload() }} target={data.name} hint={restricted ? "Jalankan setelah tim Mengantar memastikan pembatasan akun seller ini sudah dicabut. Bila Mengantar memberikan kuncinya, gerai terhubung kembali; bila masih ditolak, status tidak berubah." : "Membaca kunci aktif terbaru dari Mengantar (tanpa merotasi) bila pemilik mengganti kunci langsung di Seller Web Mengantar."} /> : null}
              {canRotate ? <ReasonAction label="Rotasi Kunci Seller" confirmLabel="Ya, Rotasi Kunci" variant="destructive" path={`/sistem/rotasi-kunci/${data.slug}`} silent onDone={(r) => { const out = r as RotationResult; setRotated(out.readBack ? resolveMsg(out) : rotationMsg(out)); reload() }} target={`${data.name} (${data.slug})`} hint="Gunakan bila kunci API seller diduga bocor. Kunci lama diganti dan pengiriman gerai ini dijeda sebentar selama rotasi." /> : null}
              {needsResolve ? <ReasonAction label="Selesaikan Rotasi Tertunda" confirmLabel="Periksa Kunci" variant="outline" path={`/sistem/rotasi-kunci/${data.slug}`} extra={{ mode: "resolve" }} silent onError={(code) => { if (code === "NO_ROTATION_PENDING") { setRotated({ tone: "warn", text: "Belum ada rotasi yang bisa diperiksa sekarang. Status di halaman ini dimuat ulang; lihat Status rotasi kunci di atas. Pemeriksaan otomatis tidak memastikan kunci sudah berganti: jika kunci lama masih diduga bocor, jalankan Rotasi Kunci Seller lagi setelah statusnya Normal." }); reload() } }} onDone={(r) => { setRotated(resolveMsg(r as RotationResult)); reload() }} target={data.name} hint="Membaca kunci aktif dari Mengantar untuk menutup rotasi yang belum selesai tanpa merotasi ulang." /> : null}
            </div>
          ) : null}
          {rotated ? <p role={rotated.tone === "danger" ? "alert" : "status"} className={`mt-3 border-l-4 py-1 pl-3 text-sm font-medium ${rotated.tone === "safe" ? "border-safe text-safe" : rotated.tone === "warn" ? "border-warn text-warn" : "border-danger text-danger"}`}>{rotated.text}</p> : null}
        </SectionCard>
        <SectionCard icon={SlidersHorizontalIcon} title="Kontrol">
          <ul className="flex flex-col divide-y divide-slate-100">
            <li className="flex flex-wrap items-center justify-between gap-3 pb-3">
              <span className="flex flex-col"><span className="text-sm font-medium">Masking label</span><span className="text-xs text-muted-foreground">{data.masking_enabled ? "Aktif" : "Nonaktif"} · kuota harian <span className="tabular-nums">{data.masking_daily_quota ?? "tanpa batas"}</span></span></span>
              <span className="flex flex-wrap gap-2">
                <ReasonAction
                  label="Ubah kuota"
                  confirmLabel="Simpan kuota"
                  variant="outline"
                  path={`/gerai/${data.slug}/masking`}
                  extra={{ enabled: Boolean(data.masking_enabled) }}
                  onDone={reload}
                  target={data.name}
                  field={{
                    name: "dailyQuota",
                    label: "Kuota masking per hari",
                    initial: data.masking_daily_quota === null ? "" : String(data.masking_daily_quota),
                    description: "0–10.000 kiriman dengan pengirim disamarkan. Kosongkan untuk tanpa batas.",
                    inputMode: "numeric",
                    invalid: "Isi kuota dengan angka 0–10.000 tanpa titik, atau kosongkan untuk tanpa batas.",
                    parse: (raw) => (raw === "" ? null : /^\d{1,5}$/.test(raw) && Number(raw) <= 10_000 ? Number(raw) : undefined),
                  }}
                />
                <ReasonAction label={data.masking_enabled ? "Nonaktifkan masking" : "Aktifkan masking"} confirmLabel="Simpan" variant="outline" path={`/gerai/${data.slug}/masking`} extra={{ enabled: !data.masking_enabled, dailyQuota: data.masking_daily_quota }} onDone={reload} target={data.name} />
              </span>
            </li>
            <li className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="flex flex-col"><span className="text-sm font-medium">Domain sendiri (Pro)</span><span className="text-xs text-muted-foreground">{data.custom_domain_enabled ? "Diizinkan" : "Tidak diizinkan"}</span></span>
              <ReasonAction label={data.custom_domain_enabled ? "Cabut izin domain sendiri" : "Izinkan domain sendiri"} confirmLabel="Simpan" variant="outline" path={`/gerai/${data.slug}/custom-domain`} extra={{ enabled: !data.custom_domain_enabled }} onDone={reload} target={data.name} hint="Mencabut izin tidak menghapus domain yang sudah aktif; hapus lewat tab Domain Mitra." />
            </li>
            <li className="flex flex-wrap items-center justify-between gap-3 pt-3">
              <span className="flex flex-col"><span className="text-sm font-medium">{data.status === "suspended" ? "Gerai dibekukan" : "Bekukan gerai"}</span><span className="text-xs text-muted-foreground">Membekukan menutup mini-site (403) dan ruang kerja dalam 30 detik.</span></span>
              <ReasonAction label={data.status === "suspended" ? "Aktifkan kembali" : "Bekukan gerai"} confirmLabel={data.status === "suspended" ? "Aktifkan" : "Bekukan"} variant={data.status === "suspended" ? "outline" : "destructive"} path={`/gerai/${data.slug}/status`} extra={{ status: data.status === "suspended" ? "active" : "suspended" }} onDone={reload} target={data.name} hint={data.status === "suspended" ? "Mini-site dan ruang kerja gerai dibuka kembali." : "Mini-site gerai menjawab 403 dan ruang kerja tertutup dalam 30 detik."} />
            </li>
          </ul>
        </SectionCard>
      </div>
      <TicketCounts slug={data.slug} />
      <SectionCard
        icon={PercentIcon} title="Diskon Ekspedisi Mengantar"
        description={
          data.discounts?.summary ? (
            <span className="flex flex-wrap gap-1.5 tabular-nums">
              <StatusBadge tone="safe">{data.discounts.summary.sesuai} sesuai</StatusBadge>
              {data.discounts.summary.belum ? <StatusBadge tone="warn">{data.discounts.summary.belum} belum</StatusBadge> : null}
              {data.discounts.summary.selisih ? <StatusBadge tone="danger">{data.discounts.summary.selisih} selisih</StatusBadge> : null}
            </span>
          ) : undefined
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {data.connection?.hasKey ? (
              <RecheckButton
                size="sm"
                label="Verifikasi Ulang"
                busyLabel="Memverifikasi…"
                path="/tarif/verifikasi-ulang"
                body={{ tenantId: data.id }}
                onDone={reload}
                done={(r) => {
                  const v = r as { observed: number }
                  return v.observed ? `${v.observed} layanan berhasil diperiksa dari Mengantar.` : "Selesai diperiksa; belum ada tarif baru dari Mengantar."
                }}
              />
            ) : null}
            {data.connection?.hasKey ? (
              <ReasonAction
                label="Tarik dari Mengantar"
                confirmLabel="Tarik & Terapkan"
                variant="outline"
                path={`/tarif/gerai/${data.id}/tarik-mengantar`}
                onDone={reload}
                target={data.name}
                hint={TARIK_HINT}
              />
            ) : null}
            <Button size="sm" variant="outline" render={<Link to="/tarif/$tenantId" params={{ tenantId: data.id }} />}>
              Kelola Tarif
            </Button>
          </div>
        }
        flush
      >
        <DataTableShell
          bare
          caption={`Diskon ekspedisi ${data.name}`}
          rows={data.discounts?.items ?? []}
          rowKey={(r) => r.service_code}
          empty={<EmptyState icon={PercentIcon} title="Belum ada aturan diskon" body="Klik Tarik dari Mengantar setelah akun Mengantar aktif." />}
          columns={[
            {
              key: "svc",
              header: "Layanan",
              cell: (r) => (
                <div className="flex items-center gap-2.5">
                  <CourierLogo code={r.courier_code ?? r.service_code} name={r.display_name} decorative />
                  <span className="font-medium">{r.display_name}</span>
                </div>
              ),
            },
            { key: "assigned", header: "Diskon Gerai", align: "right", cell: (r) => pct(r.assigned_bps) },
            { key: "observed", header: "Teramati", align: "right", cell: (r) => <span className="font-medium">{pct(r.observed_bps)}</span> },
            { key: "state", header: "Status", cell: (r) => <StatusBadge tone={DISC_STATE[r.verification_state].tone}>{DISC_STATE[r.verification_state].label}</StatusBadge> },
            { key: "at", header: "Diperiksa", wide: true, cell: (r) => <span className="text-muted-foreground tabular-nums">{formatDate(r.observed_at)}</span> },
          ]}
          mobile={(r) => (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <CourierLogo code={r.courier_code ?? r.service_code} name={r.display_name} decorative />
                  <span className="font-medium">{r.display_name}</span>
                </div>
                <StatusBadge tone={DISC_STATE[r.verification_state].tone}>{DISC_STATE[r.verification_state].label}</StatusBadge>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
                <span>Diskon Gerai: <strong className="text-slate-900">{pct(r.assigned_bps)}</strong></span>
                <span>Teramati: <strong className="text-slate-900">{pct(r.observed_bps)}</strong></span>
              </div>
            </div>
          )}
        />
      </SectionCard>
      <SectionCard title="Alamat" flush>
        <DataTableShell
          bare
          caption="Alamat gerai"
          rows={data.hostnames}
          rowKey={(h) => h.hostname}
          columns={[
            { key: "host", header: "Alamat", cell: (h) => <span className="font-mono whitespace-normal break-all">{h.hostname}</span> },
            { key: "kind", header: "Jenis", cell: (h) => (h.kind === "custom" ? "Domain sendiri" : "Bawaan") },
            { key: "state", header: "Status", cell: (h) => <StatusBadge tone={h.state === "active" ? "safe" : h.state === "pending" ? "warn" : "danger"}>{HOST_STATE[h.state] ?? "Status lain"}</StatusBadge> },
          ]}
        />
      </SectionCard>
    </div>
  )
}

function KV({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}
