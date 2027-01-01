import { useState } from "react"
import { useParams } from "@tanstack/react-router"
import { ArrowLeftIcon, GlobeIcon, LayoutDashboardIcon, PercentIcon, OctagonXIcon, PlugZapIcon, SlidersHorizontalIcon, TicketIcon } from "lucide-react"
import { FormAlert } from "@shared/components/auth/auth-card"
import { courierLabel } from "@shared/lib/status"
import { CourierLogo } from "@shared/components/admin/courier-logo"
import { LinkButton } from "@shared/components/admin/link-button"
import { DataTableShell } from "@shared/components/admin/data-table"
import { EmptyState, ErrorState, LoadingState, PageHeader, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { CauseBadges, DEMO_NOTE, DiscountBadge, formatDate, ONBOARDING_LABEL, RecheckButton, ReloadFailed, TARIK_HINT, returnRateText, type ReturnRate } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { agoLabel, deadlineDate } from "@shared/routes/tiket/model"
import { bpsText, CAUSE_TILE, recheckText, splitServed, syncText, type CauseCounts, type DiscountCause } from "../../lib/discount"
import { dayText, volumeText } from "../../lib/directory"
import { errorHint, KYC } from "../../lib/seller-state"
import { useApi } from "../../lib/use-api"
import { OwnerContact } from "./pemilik"

interface DiscountRule {
  service_code: string
  courier_code?: string
  display_name: string
  courier_name: string
  service_class: "regular" | "cargo"
  assigned_bps: number
  observed_bps: number | null
  is_offered?: number | null
  verification_state: "belum_diterapkan" | "sesuai" | "selisih"
  cause: DiscountCause | null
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
  api_enabled: number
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
  /** Issued parcels per WIB day; null while the gerai has no daily figures. */
  paket_7h: number | null
  paket_7h_sebelumnya: number | null
  terakhir_kirim: string | null
  demo?: boolean
  /** States only; null when the gerai's data could not be read. */
  readiness: { pickup: boolean; pinpoint: boolean; dropshipper: "off" | "on" | "refused"; score: "on" | "off" | "unknown"; refusals: { at: number; slug: string; courier: string; code: string; reason: string }[] } | null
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
const VERIFIED = (v: number | null | undefined) => (v === 1 ? "terverifikasi" : v === 0 ? "belum" : "—")
interface Tickets { perlu_dibalas: number; diproses: number; selesai: number; claimsOpen: number; syncState: "ok" | "key_missing" | "forbidden" | "failed"; syncedAt: number | null; oldestWaitingAt: number | null }
const TICKET_SYNC: Record<Exclude<Tickets["syncState"], "ok">, string> = {
  forbidden: "API Key gerai tidak mengizinkan tiket",
  key_missing: "API Key Mengantar belum tersambung",
  failed: "Pembacaan terakhir gagal",
}

/**
 * DEC-275, spec 04 §4.6: the gerai's Mengantar ticket mirror as counts and sync state only — no messages, no amounts
 * (audited read). A mirror that was never read shows dashes: 0 would claim that there are no tickets.
 */
function TicketCounts({ slug }: { slug: string }) {
  const { data, error, reload } = useApi<Tickets>(`/gerai/${encodeURIComponent(slug)}/tickets`)
  const [now] = useState(() => Date.now())
  const read = data !== null && data.syncedAt !== null
  return (
    <SectionCard
      icon={TicketIcon}
      title="Tiket Mengantar"
      description={data ? (read ? agoLabel(data.syncedAt, now) : "Belum pernah dibaca") : "Jumlah tiket dan klaim gerai ke Mengantar (hanya baca)"}
    >
      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>Jumlah tiket belum dapat dibaca.</span>
          <Button type="button" variant="outline" size="sm" onClick={reload}>Coba Lagi</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {data && data.syncState !== "ok" ? <p role="status"><StatusBadge tone="warn">{TICKET_SYNC[data.syncState]}</StatusBadge></p> : null}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([["Perlu Dibalas", data?.perlu_dibalas], ["Diproses", data?.diproses], ["Selesai", data?.selesai], ["Klaim diproses", data?.claimsOpen]] as const).map(([label, n]) => (
              <KV key={label} label={label}>
                <span className="text-xl font-semibold text-slate-950 tabular-nums">{read && typeof n === "number" ? n.toLocaleString("id-ID") : "—"}</span>
              </KV>
            ))}
          </dl>
          {data?.oldestWaitingAt ? <p className="text-sm">Menunggu dibalas sejak {deadlineDate(data.oldestWaitingAt)}</p> : null}
          <p className="text-xs text-muted-foreground">Dibaca saat gerai membuka Tiket, atau tiap 30 menit selama ada tiket berjalan.</p>
        </div>
      )}
    </SectionCard>
  )
}

/** Why this gerai's orders may be refused: states only, nothing to press (the gerai owner completes them). */
function Readiness({ slug, state }: { slug: string; state: GeraiDetail["readiness"] }) {
  // The one fact Mengantar has to be asked for: read once, after the page.
  const { data, error, loading, reload } = useApi<{ returns: "gerai" | "terpisah" | null }>(`/gerai/${encodeURIComponent(slug)}/alamat-retur`)
  const returns = data?.returns ?? null
  return (
    <section aria-labelledby="kesiapan-kirim" className="mt-4 border-t border-slate-100 pt-4">
      <h3 id="kesiapan-kirim" className="mb-3 text-sm font-semibold text-slate-950">Kesiapan kirim</h3>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-x-4 gap-y-3 sm:grid-cols-2 sm:gap-x-6">
        {state ? (
          <>
            <KV label="Alamat jemput">{state.pickup ? <StatusBadge tone="safe">Lengkap</StatusBadge> : <StatusBadge tone="warn">Belum lengkap</StatusBadge>}</KV>
            <KV label="Titik peta">
              {state.pinpoint ? (
                <StatusBadge tone="safe">Ada</StatusBadge>
              ) : (
                <span className="flex flex-col items-start gap-1">
                  <StatusBadge tone="warn">Belum ada</StatusBadge>
                  <span className="text-xs text-muted-foreground">Pos Indonesia tidak bisa menjemput</span>
                </span>
              )}
            </KV>
          </>
        ) : null}
        <KV label="Alamat retur">
          {loading ? (
            <span className="text-muted-foreground">Membaca…</span>
          ) : error ? (
            <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
              <span>Alamat retur belum dapat dibaca.</span>
              <Button type="button" variant="outline" size="sm" onClick={reload}>Coba Lagi</Button>
            </span>
          ) : returns === "gerai" ? (
            <StatusBadge tone="safe">Ke gerai</StatusBadge>
          ) : returns === "terpisah" ? (
            <StatusBadge tone="warn">Alamat terpisah</StatusBadge>
          ) : (
            <StatusBadge tone="muted">Belum terbaca</StatusBadge>
          )}
        </KV>
        {state ? (
          <>
            <KV label="Dropshipper">
              {state.dropshipper === "off" ? (
                <StatusBadge tone="muted">Tidak dipakai</StatusBadge>
              ) : state.dropshipper === "on" ? (
                <StatusBadge tone="safe">Dipakai</StatusBadge>
              ) : (
                <StatusBadge tone="warn">Ditolak Mengantar</StatusBadge>
              )}
            </KV>
            <KV label="Skor penerima">
              <StatusBadge tone={state.score === "on" ? "safe" : "muted"}>
                {state.score === "on" ? "Aktif" : state.score === "off" ? "Belum aktif" : "Belum dicek"}
              </StatusBadge>
            </KV>
          </>
        ) : null}
      </dl>
    </section>
  )
}

export function GeraiDetailPage() {
  const { slug } = useParams({ strict: false }) as { slug: string }
  const { data, error, loading, reload } = useApi<GeraiDetail>(`/gerai/${encodeURIComponent(slug)}`)
  const [rotated, setRotated] = useState<ReturnType<typeof rotationMsg> | null>(null)
  if (loading) return <div className="flex flex-col gap-4"><PageHeader title={`Gerai ${slug}`} /><LoadingState /></div>
  if (!data) return <div className="flex flex-col gap-4"><PageHeader title={`Gerai ${slug}`} /><ErrorState message={error ?? "Gerai tidak ditemukan."} onRetry={reload} /></div>
  const rules = splitServed(data.discounts?.items ?? [])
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
      <PageHeader title={data.name} description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {data.status === "suspended" ? <StatusBadge tone="danger">Dibekukan</StatusBadge> : <StatusBadge tone="safe">Aktif</StatusBadge>}
            {data.demo ? <StatusBadge tone="primary">Demo</StatusBadge> : null}
            <span className="min-w-0 break-words">{data.hostnames.find((h) => h.kind !== "custom")?.hostname ?? data.slug} · aktif sejak {formatDate(data.approved_at)}</span>
          </span>
        }>
        <LinkButton variant="outline" to="/gerai" search={{ tab: "direktori" } as never}>
          <ArrowLeftIcon aria-hidden /> Direktori
        </LinkButton>
        <LinkButton to="/gerai/$slug/dashboard" params={{ slug: data.slug } as never}>
          <LayoutDashboardIcon aria-hidden /> Dashboard Gerai
        </LinkButton>
        <LinkButton variant="outline" to="/sistem" search={{ tab: "audit", gerai: data.slug } as never}>Riwayat perubahan</LinkButton>
        {/* DEC-244: operational sync only — never touches this gerai's shipments (DEC-209). */}
        <RecheckButton label="Sinkron & Periksa Ulang" busyLabel="Menyinkronkan…" path={`/gerai/${data.slug}/sinkron`} onDone={reload} done={(d) => syncDone(d as SyncResult, data.status === "suspended")} />
      </PageHeader>
      <ReloadFailed error={error} onRetry={reload} />
      {data.demo ? <p className="text-sm text-muted-foreground">{DEMO_NOTE}</p> : null}
      {/* The counter is told "sudah dicatat untuk admin GeraiExpress": this is where the admin reads it. */}
      {data.readiness?.refusals.length ? (
        <SectionCard id="ditolak" icon={OctagonXIcon} tone="danger" title="Order ditolak Mengantar" description="14 hari terakhir" flush>
          <ul className="divide-y divide-slate-100">
            {data.readiness.refusals.map((r) => (
              <li key={`${r.slug}-${r.at}`} className="flex flex-col gap-1 px-4 py-3 text-sm md:px-5">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium tabular-nums">INV {r.slug.toUpperCase()}</span>
                  <span className="text-muted-foreground">{courierLabel(r.courier)} · {formatDate(r.at)}</span>
                </span>
                <span lang="en" className="font-mono text-xs break-words text-slate-800">{r.reason}</span>
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}
      <div className="grid items-start gap-4 md:gap-5 lg:grid-cols-2">
        <SectionCard icon={PlugZapIcon} title="Koneksi Mengantar">
          {data.connectionUnavailable ? <div className="mb-3"><FormAlert tone="warn">Data koneksi gerai ini sedang tidak terbaca. Muat ulang beberapa saat lagi; nilai di bawah belum tentu keadaan sebenarnya.</FormAlert></div> : null}
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-x-4 gap-y-3 sm:grid-cols-2 sm:gap-x-6">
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
            <KV label="Paket 7 hari"><span className="tabular-nums">{volumeText(data)}</span></KV>
            <KV label="Terakhir kirim"><span className="tabular-nums">{dayText(data.terakhir_kirim)}</span></KV>
            <KV label="Tingkat retur 30 hari terakhir"><span className="tabular-nums">{returnRateText(data.returns)}</span></KV>
            <KV label="Status rotasi kunci"><StatusBadge tone={rotationState === "idle" ? "safe" : "warn"}>{ROTATION[rotationState]}</StatusBadge></KV>
            {data.last_error_code ? <KV label="Kode terakhir"><span className="font-mono">{data.last_error_code}</span>{errorHint(data.last_error_code) ? <span className="mt-1 block text-xs text-muted-foreground">{errorHint(data.last_error_code)}</span> : null}</KV> : null}
          </dl>
          <Readiness slug={data.slug} state={data.readiness} />
          {retryable || canSyncKey || canRotate || needsResolve ? (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              {retryable ? <ReasonAction label="Ulangi pendaftaran seller" confirmLabel="Ulangi" variant="outline" path={`/gerai/${data.slug}/onboarding/retry`} onDone={reload} target={data.name} hint="Status belum pasti diperiksa ulang ke Mengantar, tidak mendaftar dua kali." /> : null}
              {canSyncKey ? <ReasonAction label="Ambil Ulang API Key" confirmLabel="Ambil Ulang" variant="outline" path={`/gerai/${data.slug}/sinkron-kunci`} silent onDone={(r) => { setRotated(keySyncMsg(r as KeySyncResult, restricted)); reload() }} target={data.name} hint={restricted ? "Jalankan setelah tim Mengantar memastikan pembatasan akun seller ini sudah dicabut. Bila Mengantar memberikan kuncinya, gerai terhubung kembali; bila masih ditolak, status tidak berubah." : "Membaca kunci aktif terbaru dari Mengantar (tanpa merotasi) bila pemilik mengganti kunci langsung di Seller Web Mengantar."} /> : null}
              {canRotate ? <ReasonAction label="Rotasi Kunci Seller" confirmLabel="Ya, Rotasi Kunci" variant="destructive" path={`/sistem/rotasi-kunci/${data.slug}`} silent onDone={(r) => { const out = r as RotationResult; setRotated(out.readBack ? resolveMsg(out) : rotationMsg(out)); reload() }} target={`${data.name} (${data.slug})`} hint="Gunakan bila kunci API seller diduga bocor. Kunci lama diganti dan pengiriman gerai ini dijeda sebentar selama rotasi." /> : null}
              {needsResolve ? <ReasonAction label="Selesaikan Rotasi Tertunda" confirmLabel="Periksa Kunci" variant="outline" path={`/sistem/rotasi-kunci/${data.slug}`} extra={{ mode: "resolve" }} silent onError={(code) => { if (code === "NO_ROTATION_PENDING") { setRotated({ tone: "warn", text: "Belum ada rotasi yang bisa diperiksa sekarang. Status di halaman ini dimuat ulang; lihat Status rotasi kunci di atas. Pemeriksaan otomatis tidak memastikan kunci sudah berganti: jika kunci lama masih diduga bocor, jalankan Rotasi Kunci Seller lagi setelah statusnya Normal." }); reload() } }} onDone={(r) => { setRotated(resolveMsg(r as RotationResult)); reload() }} target={data.name} hint="Membaca kunci aktif dari Mengantar untuk menutup rotasi yang belum selesai tanpa merotasi ulang." /> : null}
            </div>
          ) : null}
          {rotated ? <div className="mt-3"><FormAlert tone={rotated.tone}>{rotated.text}</FormAlert></div> : null}
        </SectionCard>
        <div className="flex min-w-0 flex-col gap-4 md:gap-5">
          <SectionCard icon={SlidersHorizontalIcon} title="Kontrol">
            <ul className="flex flex-col divide-y divide-slate-100">
              <li className="flex flex-wrap items-center justify-between gap-3 pb-3">
                <span className="flex flex-col"><span className="text-sm font-medium">Masking label</span><span className="text-xs text-muted-foreground">{data.masking_enabled ? "Aktif" : "Nonaktif"} · kuota harian <span className="tabular-nums">{data.masking_daily_quota?.toLocaleString("id-ID") ?? "tanpa batas"}</span></span></span>
                <span className="flex flex-wrap gap-2">
                  <ReasonAction
                    label="Ubah kuota"
                    confirmLabel="Simpan kuota"
                    variant="outline"
                    path={`/gerai/${data.slug}/masking`}
                    extra={{ enabled: Boolean(data.masking_enabled) }}
                    disabled={error !== null}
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
                  <ReasonAction label={data.masking_enabled ? "Nonaktifkan masking" : "Aktifkan masking"} confirmLabel="Simpan" variant="outline" path={`/gerai/${data.slug}/masking`} extra={{ enabled: !data.masking_enabled, dailyQuota: data.masking_daily_quota }} disabled={error !== null} onDone={reload} target={data.name} />
                </span>
              </li>
              <li className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="flex flex-col"><span className="text-sm font-medium">Domain sendiri (Pro)</span><span className="text-xs text-muted-foreground">{data.custom_domain_enabled ? "Diizinkan" : "Tidak diizinkan"}</span></span>
                <ReasonAction label={data.custom_domain_enabled ? "Cabut izin domain sendiri" : "Izinkan domain sendiri"} confirmLabel="Simpan" variant="outline" path={`/gerai/${data.slug}/custom-domain`} extra={{ enabled: !data.custom_domain_enabled }} onDone={reload} target={data.name} hint="Mencabut izin tidak menghapus domain yang sudah aktif; hapus lewat tab Domain Mitra." />
              </li>
              <li className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="flex flex-col"><span className="text-sm font-medium">API &amp; MCP</span><span className="text-xs text-muted-foreground">{data.api_enabled ? "Aktif" : "Nonaktif"}</span></span>
                <ReasonAction label={data.api_enabled ? "Nonaktifkan API" : "Aktifkan API"} confirmLabel="Simpan" variant="outline" path={`/gerai/${data.slug}/api`} extra={{ enabled: !data.api_enabled }} onDone={reload} target={data.name} hint={data.api_enabled ? "Semua kunci API gerai ini langsung berhenti, tetapi tidak dihapus." : "Pemilik gerai bisa membuat kunci di Pengaturan › API & MCP."} />
              </li>
              <li className="flex flex-wrap items-center justify-between gap-3 pt-3">
                <span className="flex flex-col"><span className="text-sm font-medium">{data.status === "suspended" ? "Gerai dibekukan" : "Bekukan gerai"}</span><span className="text-xs text-muted-foreground">{data.status === "suspended" ? "Situs gerai dan ruang kerja sedang ditutup." : "Membekukan menutup situs gerai dan ruang kerja dalam 30 detik."}</span></span>
                <ReasonAction label={data.status === "suspended" ? "Aktifkan kembali" : "Bekukan gerai"} confirmLabel={data.status === "suspended" ? "Aktifkan" : "Bekukan"} variant={data.status === "suspended" ? "outline" : "destructive"} path={`/gerai/${data.slug}/status`} extra={{ status: data.status === "suspended" ? "active" : "suspended" }} onDone={reload} target={data.name} hint={data.status === "suspended" ? "Situs gerai dan ruang kerja gerai dibuka kembali." : "Situs gerai dan ruang kerja ditutup dalam 30 detik."} />
              </li>
            </ul>
          </SectionCard>
          <TicketCounts slug={data.slug} />
          <OwnerContact key={data.slug} slug={data.slug} />
        </div>
      </div>
      <SectionCard
        icon={PercentIcon} title="Diskon Ekspedisi Mengantar"
        description={
          data.discounts?.summary ? (
            <span className="flex flex-wrap gap-1.5 tabular-nums">
              <CauseBadges sesuai={rules.served.filter((r) => r.cause === null).length} causes={causesOf(rules.served)} />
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
                done={(r) => recheckText(r as Parameters<typeof recheckText>[0])}
              />
            ) : null}
            {data.connection?.hasKey ? (
              <ReasonAction
                label="Tarik dari Mengantar"
                confirmLabel="Tarik & Terapkan"
                variant="outline"
                path={`/tarif/gerai/${data.id}/tarik-mengantar`}
                size="sm"
                onDone={reload}
                done={(d) => syncText(d as Parameters<typeof syncText>[0])}
                target={data.name}
                hint={TARIK_HINT}
              />
            ) : null}
            <LinkButton size="sm" variant="outline" to="/tarif/$tenantId" params={{ tenantId: data.id } as never}>
              Atur Diskon
            </LinkButton>
          </div>
        }
        flush
      >
        <DataTableShell
          bare
          caption={`Diskon ekspedisi ${data.name}`}
          rows={rules.served}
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
            { key: "assigned", header: "Diskon Gerai", align: "right", cell: (r) => bpsText(r.assigned_bps) },
            { key: "observed", header: "Terbaca", align: "right", cell: (r) => <><span className="font-medium">{bpsText(r.observed_bps)}</span>{r.observed_at ? <span className="block text-xs whitespace-normal text-muted-foreground @[56rem]:hidden">{formatDate(r.observed_at)}</span> : null}</> },
            { key: "state", header: "Status", cell: (r) => <DiscountBadge rule={r} /> },
            { key: "at", header: "Dibaca", wide: true, cell: (r) => <span className="text-muted-foreground tabular-nums">{formatDate(r.observed_at)}</span> },
          ]}
          mobile={(r) => (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <CourierLogo code={r.courier_code ?? r.service_code} name={r.display_name} decorative />
                  <span className="font-medium">{r.display_name}</span>
                </div>
                <DiscountBadge rule={r} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
                <span>Diskon Gerai: <strong className="text-slate-900">{bpsText(r.assigned_bps)}</strong></span>
                <span>Terbaca: <strong className="text-slate-900">{bpsText(r.observed_bps)}</strong></span>
                {r.observed_at ? <span>Dibaca {formatDate(r.observed_at)}</span> : null}
              </div>
            </div>
          )}
        />
        {rules.gone.length ? <p className="px-4 py-3 text-xs text-muted-foreground md:px-5">Tidak dilayani di titik jemput: {rules.gone.join(", ")}.</p> : null}
      </SectionCard>
      <SectionCard icon={GlobeIcon} title="Alamat" flush>
        <DataTableShell
          bare
          caption="Alamat gerai"
          rows={data.hostnames}
          rowKey={(h) => h.hostname}
          columns={[
            { key: "host", header: "Alamat", wrap: true, cell: (h) => <span className="font-mono text-xs break-all">{h.hostname}</span> },
            { key: "kind", header: "Jenis", cell: (h) => (h.kind === "custom" ? "Domain sendiri" : "Bawaan") },
            { key: "state", header: "Status", cell: (h) => <StatusBadge tone={h.state === "active" ? "safe" : h.state === "pending" ? "warn" : "danger"}>{HOST_STATE[h.state] ?? "Status lain"}</StatusBadge> },
          ]}
          mobile={(h) => (
            <div className="flex flex-col gap-1.5">
              <span className="font-mono text-xs break-all text-slate-950">{h.hostname}</span>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{h.kind === "custom" ? "Domain sendiri" : "Bawaan"}</span>
                <StatusBadge tone={h.state === "active" ? "safe" : h.state === "pending" ? "warn" : "danger"}>{HOST_STATE[h.state] ?? "Status lain"}</StatusBadge>
              </div>
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}

const causesOf = (items: DiscountRule[]): CauseCounts =>
  Object.fromEntries((Object.keys(CAUSE_TILE) as DiscountCause[]).map((c) => [c, items.filter((r) => r.cause === c).length])) as CauseCounts

function KV({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}
