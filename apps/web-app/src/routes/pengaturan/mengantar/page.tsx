import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { Link, useRouter } from "@tanstack/react-router"
import { CheckCircle2Icon, ChevronDownIcon, ExternalLinkIcon, InfoIcon, KeyRoundIcon, PlugZapIcon, RefreshCwIcon, WalletIcon, WebhookIcon } from "lucide-react"
import { Button } from "../../../components/ui/button"
import { CopyField, SectionCard, StatusBadge } from "../../../components/admin/page"
import { AnchorButton } from "../../../components/admin/link-button"
import { readTime, type BalanceInfo } from "../../../components/balance-advice"
import { CorrectionForm } from "./correction-form"
import { readSettingsCache, SettingsLayout, writeSettingsCache } from "../index/shared"
import { Skeleton } from "../../../components/ui/skeleton"
import { FormAlert } from "../../../components/auth/auth-card"
import { TextField } from "../../../components/auth/text-field"
import { api, ApiError } from "../../../lib/api"
import { sellerWebUrl } from "../../../lib/mengantar-web"
import { KYC_LABEL } from "../../../lib/status"
import { connectWaitText, type ConnectWait } from "../../../lib/connect-wait"
import { ErrorState } from "../../../shell/states"
import { isOwner, refreshCounterStatus, useWorkspace } from "../../../shell/workspace"

// Pengaturan › Mengantar (PR-02b, visual 08 §2): Mengantar account status, seller key sync (for Partner sellers who
// regenerated their own key in Seller Web), BYOK paste-your-own-key fallback, manual polling, and optional real-time
// Webhook setup (gradual per-account rollout in Mengantar production).
interface Settings {
  webhookUrl: string | null
  webhookState: "unconfigured" | "awaiting_seller_setup" | "active" | "secret_mismatch" | "paused" | null
  hasSecret: boolean
  lastEventAt: number | null
  lastFailureAt: number | null
  lastPolledAt: number | null
  lastSyncStatus: string | null
  onboardingState: string | null
  sellerId: string | null
  sellerEmail?: string | null
  /** The number registered on the seller account (the pickup contact's). */
  sellerPhone?: string | null
  /** Set while the account is not connected yet. */
  connectWait?: ConnectWait | null
  environment: "sandbox" | "production" | null
  keyVersion?: number
  rotationState?: "idle" | "in_flight" | "unknown"
  lastErrorCode?: string | null
  canSyncKey?: boolean
  canManualPoll?: boolean
  /** DEC-271: Mengantar sends this gerai's statuses to the GeraiExpress partner webhook (nothing to set up). */
  partnerWebhook?: boolean
  /** Mengantar refused the seller phone or email; the owner corrects it here. */
  correction?: { field: "phone" | "email"; phone: string } | null
  verification?: {
    kycStatus: "unverified" | "pending" | "verified" | "rejected" | null
    emailVerified: boolean | null
    phoneVerified: boolean | null
    active: boolean | null
    checkedAt: number
  } | null
  /** Mengantar's last answers about the receiver score; null or absent = nothing to show. */
  receiverScore?: ScoreAccess | null
}

type ScoreAccess = "active" | "limited" | "forbidden" | "unknown"
const SCORE_LABEL: Record<ScoreAccess, string> = { active: "Aktif", limited: "Batas hari ini habis", forbidden: "Belum aktif", unknown: "Belum dicek" }

// The way back runs through the Super Admin console, so the owner is sent to GeraiExpress, not to Mengantar.
const RESTRICTED_HELP = "Mengantar menonaktifkan akun atau API key gerai ini, jadi kiriman baru tidak bisa dibuat. Hubungi bantuan@geraiexpress.com; tim kami mengurusnya dengan Mengantar."

/** One line for the account cell: KYC outcome, then what is still unverified (email, HP). */
function verificationLine(v: NonNullable<Settings["verification"]>): string {
  const missing = [v.emailVerified === false ? "email" : null, v.phoneVerified === false ? "nomor HP" : null].filter(Boolean)
  const kyc = v.kycStatus ? KYC_LABEL[v.kycStatus] : "Status belum tersedia"
  return missing.length ? `${kyc} · ${missing.join(" dan ")} belum diverifikasi` : kyc
}

type SyncKeyResponse = {
  result:
    | { state: "synced"; changed: boolean; keyVersion: number; webhookSecretReset: boolean }
    | { state: "restricted"; code: string }
    | { state: "failed"; code: string; retryAfterSeconds?: number }
  settings: Settings
}

/** Returns go to another address: the owner brings them back here, confirmed in place (ADR-0005). */
function ReturnAddressWarning({ disabled }: { disabled: boolean }) {
  const [state, setState] = useState<"idle" | "confirm" | "saving" | "done">("idle")
  const [error, setError] = useState<string | null>(null)
  async function turnOff() {
    setState("saving")
    setError(null)
    try {
      await api("/settings/mengantar/return-address/off", { method: "POST" })
      setState("done")
    } catch (e) {
      setError(e instanceof ApiError && e.status ? e.body.message : "Belum bisa diubah. Coba lagi.")
      setState("confirm")
    }
  }
  if (state === "done") return <FormAlert tone="safe">Alamat retur dikembalikan ke gerai.</FormAlert>
  return (
    <div className="flex flex-col items-start gap-3">
      <FormAlert tone="warn">
        Alamat jemput gerai di Mengantar memakai alamat retur terpisah. Paket retur JNE, SiCepat, SAP, dan SPX Express dikirim ke alamat itu, jadi tidak tiba di Meja Retur gerai.
      </FormAlert>
      {state === "idle" ? (
        <Button type="button" variant="outline" disabled={disabled} onClick={() => setState("confirm")}>Kembalikan Retur ke Gerai</Button>
      ) : (
        <>
          <p className="text-sm text-slate-700">Berlaku untuk kiriman berikutnya. Kiriman yang sudah terbit tetap memakai alamat retur lama.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={state === "saving"} onClick={turnOff}>{state === "saving" ? "Menyimpan…" : "Ya, Kembalikan"}</Button>
            <Button type="button" variant="outline" disabled={state === "saving"} onClick={() => { setState("idle"); setError(null) }}>Batal</Button>
          </div>
          {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
        </>
      )}
    </div>
  )
}

/** `Skor penerima COD`: what Mengantar last answered. `Cek Lagi` forgets a refusal; the next COD recipient asks again. */
function ReceiverScoreLine({ state, disabled, onRetried }: { state: ScoreAccess; disabled: boolean; onRetried: () => void }) {
  const [step, setStep] = useState<"idle" | "saving" | "done">("idle")
  const [error, setError] = useState<string | null>(null)
  async function retry() {
    setStep("saving")
    setError(null)
    try {
      await api("/settings/mengantar/receiver-score/retry", { method: "POST" })
      setStep("done")
      onRetried()
    } catch (e) {
      setError(e instanceof ApiError && e.status ? e.body.message : "Belum bisa dicek. Coba lagi.")
      setStep("idle")
    }
  }
  return (
    <div data-receiver-score className="flex flex-col items-start gap-2 border-t border-slate-100 px-4 py-2.5 text-xs md:px-5">
      <p className="flex w-full flex-wrap items-baseline justify-between gap-2">
        <span className="text-muted-foreground">Skor penerima COD</span>
        <span className="font-medium text-slate-700">{SCORE_LABEL[state]}</span>
      </p>
      {state === "forbidden" ? (
        <>
          <p className="text-slate-700">Minta akses skor penerima ke CS Mengantar, lalu tekan Cek Lagi.</p>
          <Button type="button" variant="outline" size="sm" disabled={disabled || step === "saving"} onClick={retry}>{step === "saving" ? "Menyimpan…" : "Cek Lagi"}</Button>
        </>
      ) : step === "done" ? <p role="status" className="text-slate-700">Akan dicek pada penerima COD berikutnya.</p> : null}
      {error ? <p role="alert" className="text-danger">{error}</p> : null}
    </div>
  )
}

type PollResponse = {
  polled: number
  changed: number
  failed: number
  settings: Settings
}

/** Key-read refusals a retry cannot change (the server's codes; never shown to the owner). */
const SYNC_NEEDS_SUPPORT = new Set(["SELLER_NOT_FOUND", "UNAUTHORIZED", "INVALID_TIMESTAMP", "IP_NOT_ALLOWED"])

function statusMeta(data: Settings | null): { label: string; tone: "safe" | "warn" | "danger" | "muted"; help: string } {
  if (!data) return { label: "Belum diatur", tone: "muted", help: "Hubungkan akun Mengantar terlebih dahulu." }
  if (data.onboardingState === "provider_restricted") {
    return {
      label: "Dibatasi Mengantar",
      tone: "danger",
      help: RESTRICTED_HELP,
    }
  }
  if (data.onboardingState === "existing_account_required") {
    return {
      label: "Perlu API key sendiri",
      tone: "warn",
      help: "Email gerai sudah terdaftar di Mengantar. Tempel API key akun Mengantar Anda di bawah agar gerai langsung aktif.",
    }
  }
  if (data.rotationState && data.rotationState !== "idle") {
    return {
      label: "Rotasi kunci berjalan",
      tone: "warn",
      help: "Kunci API Mengantar sedang diperbarui. Penerbitan resi dijeda sebentar sampai selesai.",
    }
  }
  if (data.verification?.active === false) {
    return {
      label: "Dinonaktifkan Mengantar",
      tone: "danger",
      help: RESTRICTED_HELP,
    }
  }
  if (data.partnerWebhook) {
    if (data.webhookState === "paused") {
      return {
        label: "Kabar status terlambat",
        tone: "warn",
        help: "Kabar terbaru dari Mengantar belum masuk. Status kiriman tetap kami periksa berkala setiap jam.",
      }
    }
    return {
      label: "Status otomatis aktif",
      tone: "safe",
      help: "Akun Mengantar aktif untuk cek ongkir dan cetak resi. Mengantar mengirim kabar status kiriman langsung ke GeraiExpress, jadi tidak ada webhook yang perlu Anda atur.",
    }
  }
  if (data.webhookState === "active") {
    return { label: "Webhook aktif", tone: "safe", help: "Akun Mengantar aktif dan status kiriman diperbarui otomatis begitu Mengantar mengirim kabar." }
  }
  if (data.webhookState === "secret_mismatch") {
    return {
      label: "Webhook Secret tidak cocok",
      tone: "danger",
      help: "Kabar webhook dari Mengantar ditolak karena Webhook Secret berbeda (misalnya setelah API key diganti). Salin ulang secret terbaru dari Mengantar lalu simpan di bawah.",
    }
  }
  if (data.webhookState === "paused") {
    return {
      label: "Webhook dijeda Mengantar",
      tone: "danger",
      help: "Mengantar menjeda pengiriman webhook. Aktifkan kembali di Mengantar › Pengaturan › Integrasi (tab Webhook). Status kiriman tetap kami periksa berkala setiap jam.",
    }
  }
  if (data.correction) {
    return {
      label: "Data perlu diperbaiki",
      tone: "danger",
      help: `Mengantar menolak ${data.correction.field === "phone" ? "nomor HP" : "email"} yang didaftarkan, jadi pengiriman belum bisa dibuat. Perbaiki datanya di bawah.`,
    }
  }
  if (data.onboardingState === "registration_unknown" || data.onboardingState === "registration_pending") {
    const wait = data.connectWait ?? "retrying"
    return {
      label: wait === "retrying" ? "Sedang dihubungkan" : wait === "daily_limit" ? "Menunggu kuota" : "Belum terhubung",
      tone: "warn",
      help: connectWaitText(wait),
    }
  }
  const connected = data.onboardingState === "connected" || data.onboardingState === "byok_connected"
  if (connected) {
    return {
      label: "Sinkron otomatis aktif",
      tone: "safe",
      help: "Akun Mengantar aktif untuk cek ongkir dan cetak resi. Status kiriman diperbarui otomatis secara berkala setiap jam (plus tombol Sinkronkan Status di tiap INV) — Anda tidak perlu mengatur webhook.",
    }
  }
  return { label: "Belum terhubung", tone: "muted", help: "Hubungkan akun Mengantar terlebih dahulu." }
}

const fmt = (ms: number | null) =>
  ms ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms) + " WIB" : "—"

const rp = (n: number) => `${n < 0 ? "-" : ""}Rp ${Math.abs(n).toLocaleString("id-ID")}`

interface BalanceSummary {
  balance: number | null
  safeBalance: number | null
  reserve: number
  unpaidHold: { count: number; amount: number }
  lastSyncAt: number | null
}

function nextStepMeta(data: Settings, bal: BalanceSummary | null, currentBalance: number | null): string {
  const connected = data.onboardingState === "connected" || data.onboardingState === "byok_connected"
  if (data.onboardingState === "provider_restricted" || data.verification?.active === false) {
    return "Hubungi bantuan@geraiexpress.com agar tim kami membantu mengurus pembatasan dengan Mengantar."
  }
  if (data.correction) {
    return `Perbaiki ${data.correction.field === "phone" ? "nomor HP" : "email"} akun Mengantar di formulir di bawah lalu simpan.`
  }
  if (data.onboardingState === "existing_account_required") {
    return "Ikuti 4 langkah di bawah untuk menyalin API Key dari akun Mengantar Anda, lalu tekan Hubungkan Akun."
  }
  if (data.rotationState && data.rotationState !== "idle") {
    return "Tunggu sebentar sampai pembaruan kunci selesai sebelum menerbitkan resi baru."
  }
  if (data.onboardingState === "registration_unknown" || data.onboardingState === "registration_pending") {
    return connectWaitText(data.connectWait ?? "retrying")
  }
  if (data.webhookState === "secret_mismatch") {
    return "Salin ulang Webhook Secret terbaru dari Mengantar lalu simpan di bagian Webhook di bawah."
  }
  if (data.webhookState === "paused") {
    return "Aktifkan kembali Webhook di Seller Web Mengantar bila ingin kabar langsung; sementara ini status tetap diperiksa tiap jam."
  }
  if (!connected) {
    return "Hubungkan akun Mengantar terlebih dahulu agar gerai bisa cek ongkir dan menerbitkan resi."
  }
  if (bal && bal.unpaidHold.count > 0) {
    return `Top-up saldo di Seller Web Mengantar, lalu tekan Cek Saldo dan lanjutkan ${bal.unpaidHold.count} kiriman yang menunggu saldo.`
  }
  if (currentBalance === null) {
    return "Tekan Cek Saldo untuk membaca sisa saldo Mengantar terbaru Anda."
  }
  return "Tidak ada tindakan yang diperlukan. Top-up saldo atau cairkan COD kapan saja di Seller Web Mengantar."
}

export function PengaturanMengantarPage() {
  const router = useRouter()
  const w = useWorkspace()
  const owner = isOwner(w)
  const cacheKey = `mengantar:${w.tenant.id}`
  const balanceCacheKey = `mengantar-balance:${w.tenant.id}`
  const [data, setData] = useState<Settings | null>(() => readSettingsCache<Settings>(cacheKey))
  const [bal, setBal] = useState<BalanceSummary | null>(() => (owner ? readSettingsCache<BalanceSummary>(balanceCacheKey) : null))
  const [balRead, setBalRead] = useState<BalanceInfo | null>(null)
  const [checkingBal, setCheckingBal] = useState(false)
  const [balErr, setBalErr] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [secret, setSecret] = useState("")
  const [fieldError, setFieldError] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [byokKey, setByokKey] = useState("")
  const [byokErr, setByokErr] = useState<string | undefined>()
  const [byokSaving, setByokSaving] = useState(false)
  const [byokDone, setByokDone] = useState(false)
  const [syncingKey, setSyncingKey] = useState(false)
  const [syncKeyNote, setSyncKeyNote] = useState<{ tone: "safe" | "warn" | "danger"; text: string } | null>(null)
  const [polling, setPolling] = useState(false)
  const [pollNote, setPollNote] = useState<{ tone: "safe" | "warn" | "danger"; text: string } | null>(null)
  const [webhookExpanded, setWebhookExpanded] = useState(false)
  const [secretEditing, setSecretEditing] = useState(false)
  // TASK-740: a saved key is shown as saved; `Ubah API Key` opens the field, with the emailed code when the key works.
  const [keyChange, setKeyChange] = useState<null | { otpId: string | null; email: string | null }>(null)
  const [keyCode, setKeyCode] = useState("")
  const [keyCodeErr, setKeyCodeErr] = useState<string | undefined>()
  const [startingChange, setStartingChange] = useState(false)
  const gen = useRef(0)

  const load = useCallback(() => {
    const mine = ++gen.current
    api<Settings>("/settings/mengantar")
      .then((d) => {
        if (mine !== gen.current) return
        writeSettingsCache(cacheKey, d)
        setError(null)
        setData(d)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        if (e instanceof ApiError && e.status === 401) window.location.assign("/masuk")
        else if (!readSettingsCache<Settings>(cacheKey)) setError(e instanceof ApiError ? e.body.message : "Pengaturan tidak dapat dimuat.")
      })
  }, [cacheKey])
  useEffect(() => {
    load()
    const g = gen
    return () => {
      g.current++
    }
  }, [load])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setFieldError(undefined)
    setSaved(false)
    setSaving(true)
    try {
      const next = await api<Settings>("/settings/mengantar/webhook-secret", { body: { secret } })
      gen.current++
      writeSettingsCache(cacheKey, next)
      setData(next)
      setSecret("")
      setSaved(true)
      setSecretEditing(false)
      refreshCounterStatus()
      void router.invalidate()
    } catch (err) {
      if (err instanceof ApiError) setFieldError(err.body.field_errors.secret ?? err.body.message)
      else setFieldError("Gagal menyimpan. Coba lagi.")
    } finally {
      setSaving(false)
    }
  }

  async function connectByok(e: FormEvent) {
    e.preventDefault()
    if (byokSaving) return
    setByokErr(undefined)
    setKeyCodeErr(undefined)
    setByokDone(false)
    setByokSaving(true)
    try {
      const code = keyChange?.otpId ? { otpId: keyChange.otpId, code: keyCode.trim() } : {}
      await api("/onboarding/byok", { body: { apiKey: byokKey.trim(), ...code } })
      setByokKey("")
      setKeyCode("")
      setKeyChange(null)
      setByokDone(true)
      refreshCounterStatus()
      void router.invalidate()
      load()
    } catch (err) {
      if (err instanceof ApiError && ["OTP_INVALID", "KEY_CODE_REQUIRED", "TOO_MANY_ATTEMPTS"].includes(err.body.code)) setKeyCodeErr(err.body.message)
      else if (err instanceof ApiError) setByokErr(err.body.field_errors.apiKey ?? err.body.message)
      else setByokErr("Gagal menghubungkan API key. Coba lagi.")
    } finally {
      setByokSaving(false)
    }
  }

  async function startChange() {
    if (startingChange) return
    setStartingChange(true)
    setByokErr(undefined)
    setKeyCodeErr(undefined)
    setByokDone(false)
    try {
      const r = await api<{ needsCode: true; otpId: string; email: string } | { needsCode: false }>("/settings/mengantar/key-change", { body: {} })
      setKeyChange(r.needsCode ? { otpId: r.otpId, email: r.email } : { otpId: null, email: null })
    } catch (err) {
      setByokErr(err instanceof ApiError ? err.body.message : "Kode belum terkirim. Coba lagi.")
    } finally {
      setStartingChange(false)
    }
  }

  function cancelChange() {
    setKeyChange(null)
    setByokKey("")
    setKeyCode("")
    setByokErr(undefined)
    setKeyCodeErr(undefined)
  }

  async function syncKey() {
    if (syncingKey) return
    setSyncingKey(true)
    setSyncKeyNote(null)
    try {
      const res = await api<SyncKeyResponse>("/settings/mengantar/sync-key", { body: {} })
      gen.current++
      writeSettingsCache(cacheKey, res.settings)
      setData(res.settings)
      if (res.result.state === "synced") {
        if (res.result.changed) {
          setSyncKeyNote({
            tone: res.result.webhookSecretReset && !res.settings.partnerWebhook ? "warn" : "safe",
            text: res.result.webhookSecretReset && !res.settings.partnerWebhook
              ? `API key terbaru (v${res.result.keyVersion}) berhasil diambil dari Mengantar. Karena mengganti API key juga mengganti Webhook Secret, salin ulang Webhook Secret terbaru di formulir bawah.`
              : `API key terbaru (v${res.result.keyVersion}) berhasil disinkronkan dari Mengantar.`,
          })
        } else {
          setSyncKeyNote({ tone: "safe", text: `API key gerai (v${res.result.keyVersion}) sudah sama dengan kunci aktif di Mengantar.` })
        }
      } else if (res.result.state === "restricted") {
        setSyncKeyNote({ tone: "danger", text: RESTRICTED_HELP })
      } else {
        setSyncKeyNote({
          tone: "danger",
          text:
            res.result.code === "RATE_LIMITED"
              ? `Batas panggilan Mengantar tercapai. Coba lagi dalam ${res.result.retryAfterSeconds ?? 60} detik.`
              : SYNC_NEEDS_SUPPORT.has(res.result.code) || /^(HTTP_3|relay_)|_DEACTIVATED$/.test(res.result.code)
                ? "API key belum bisa diambil dan mengulang tidak akan membantu. Hubungi bantuan@geraiexpress.com."
                : "Mengantar belum menjawab permintaan API key. Coba lagi beberapa menit lagi.",
        })
      }
      refreshCounterStatus()
      void router.invalidate()
    } catch (err) {
      setSyncKeyNote({ tone: "danger", text: err instanceof ApiError ? err.body.message : "Gagal menyinkronkan API key." })
    } finally {
      setSyncingKey(false)
    }
  }

  async function pollNow() {
    if (polling) return
    setPolling(true)
    setPollNote(null)
    try {
      const res = await api<PollResponse>("/settings/mengantar/poll", { body: {} })
      gen.current++
      writeSettingsCache(cacheKey, res.settings)
      setData(res.settings)
      if (res.polled === 0) {
        setPollNote({ tone: "safe", text: "Tidak ada kiriman aktif yang menunggu pembaruan status saat ini." })
      } else if (res.failed > 0) {
        setPollNote({ tone: "warn", text: `${res.polled} kiriman diperiksa, ${res.changed} berubah status, ${res.failed} belum dapat dijangkau.` })
      } else {
        setPollNote({ tone: "safe", text: `${res.polled} kiriman aktif diperiksa, ${res.changed} diperbarui dari Mengantar.` })
      }
      refreshCounterStatus()
    } catch (err) {
      setPollNote({ tone: "danger", text: err instanceof ApiError ? err.body.message : "Gagal memeriksa status kiriman." })
    } finally {
      setPolling(false)
    }
  }

  const st = statusMeta(data)
  const connected = Boolean(data && (data.onboardingState === "connected" || data.onboardingState === "byok_connected"))
  // Owner-only balance snapshot for the 5-second glance (server refuses Kasir on /finance and /balance/refresh).
  useEffect(() => {
    if (!owner || !connected) return
    let live = true
    api<{ summary?: { balance: number | null; safeBalance: number | null; reserve: number; unpaidHold: { count: number; amount: number }; lastSync: { at: number | null } } }>("/finance")
      .then((d) => {
        if (!live || !d.summary) return
        const next: BalanceSummary = {
          balance: d.summary.balance,
          safeBalance: d.summary.safeBalance,
          reserve: d.summary.reserve,
          unpaidHold: d.summary.unpaidHold,
          lastSyncAt: d.summary.lastSync?.at ?? null,
        }
        writeSettingsCache(balanceCacheKey, next)
        setBal(next)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [owner, connected, balanceCacheKey])

  async function checkBalance() {
    if (!owner || checkingBal) return
    setCheckingBal(true)
    setBalErr(null)
    try {
      const r = await api<BalanceInfo>("/balance/refresh", { body: {} })
      setBalRead(r)
      if (typeof r.synced_balance_idr === "number") {
        setBal((prev) => {
          const next: BalanceSummary = {
            balance: r.synced_balance_idr!,
            safeBalance: prev ? r.synced_balance_idr! - prev.reserve : r.synced_balance_idr!,
            reserve: prev?.reserve ?? 0,
            unpaidHold: prev?.unpaidHold ?? { count: 0, amount: 0 },
            lastSyncAt: r.balance_at ?? Date.now(),
          }
          writeSettingsCache(balanceCacheKey, next)
          return next
        })
      }
    } catch (err) {
      setBalErr(err instanceof ApiError ? err.body.message : "Saldo belum bisa dibaca. Coba lagi.")
    } finally {
      setCheckingBal(false)
    }
  }

  const currentBalance = balRead?.synced_balance_idr ?? bal?.balance ?? null
  const balanceAge = balRead?.balance_at
    ? `Dicek ${readTime(balRead.balance_at)}`
    : bal?.lastSyncAt
      ? `Sinkron terakhir ${readTime(bal.lastSyncAt)}`
      : "Belum pernah dicek"
  const nextStep = data ? nextStepMeta(data, owner ? bal : null, owner ? currentBalance : null) : ""

  // A separate return address is set in Seller Web and only switched off here; an unknown answer shows nothing.
  const [returnsElsewhere, setReturnsElsewhere] = useState(false)
  useEffect(() => {
    if (!connected) return
    let live = true
    api<{ different: boolean | null }>("/settings/mengantar/return-address")
      .then((r) => live && setReturnsElsewhere(r.different === true))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [connected])
  const canByok = Boolean(data && ["existing_account_required", "byok_connected", "registration_pending"].includes(data.onboardingState ?? ""))
  const webUrl = sellerWebUrl(data?.environment)
  const showWebhookForm =
    webhookExpanded ||
    saved ||
    Boolean(fieldError) ||
    data?.webhookState === "active" ||
    data?.webhookState === "secret_mismatch" ||
    data?.webhookState === "paused"
  const accountLabel =
    data?.onboardingState === "provider_restricted"
      ? "Dibatasi Mengantar"
      : connected
        ? `${data?.onboardingState === "byok_connected" ? "Memakai API Key sendiri" : "Terdaftar lewat GeraiExpress"}${data?.environment === "sandbox" ? " · sandbox" : ""}`
        : data?.onboardingState === "existing_account_required"
          ? "Menunggu API key sendiri"
          : "Belum terhubung"

  return (
    <SettingsLayout title="Mengantar" description="Kelola koneksi akun seller Mengantar, sinkronisasi API key, dan pembaruan status kiriman.">
      {error ? <ErrorState message={error} onRetry={load} /> : null}
      {!data && !error ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Memuat pengaturan">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : null}

      {data ? (
        <>
          <SectionCard
            icon={PlugZapIcon}
            title="Status koneksi"
            description={st.help}
            action={
              // 640–1023 px: button above badge, so the description keeps a readable measure beside them.
              <div className="flex flex-wrap items-center gap-2 sm:max-lg:max-w-40 sm:max-lg:justify-end">
                {data.canManualPoll ? (
                  <Button type="button" variant="outline" size="sm" onClick={pollNow} disabled={polling || w.demo}>
                    <RefreshCwIcon aria-hidden className={polling ? "animate-spin" : ""} />
                    {polling ? "Memeriksa…" : "Periksa Status"}
                  </Button>
                ) : null}
                <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
              </div>
            }
            flush
          >
            <dl className={`grid divide-y divide-slate-100 sm:divide-x sm:divide-y-0 ${owner && connected ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
              <div className="flex flex-col gap-1 px-4 py-3.5 md:px-5">
                <dt className="text-xs text-muted-foreground">Akun Mengantar</dt>
                <dd className="text-sm font-medium text-slate-950">{accountLabel}</dd>
                <dd className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                  <span className="truncate">{data.sellerEmail ? data.sellerEmail : "—"}</span>
                  {data.keyVersion ? <span className="tabular-nums">Kunci v{data.keyVersion}</span> : null}
                </dd>
                {data.verification ? (
                  <dd className={`text-xs ${data.verification.kycStatus === "verified" ? "text-safe" : data.verification.kycStatus === "rejected" ? "text-danger" : "text-muted-foreground"}`}>
                    Verifikasi: {verificationLine(data.verification)}
                  </dd>
                ) : null}
              </div>
              {owner && connected ? (
                <div className="flex flex-col gap-1.5 px-4 py-3.5 md:px-5">
                  <dt className="text-xs text-muted-foreground">Saldo Mengantar</dt>
                  <dd className="text-xl leading-tight font-bold tracking-[-0.02em] text-slate-950 tabular-nums">
                    {currentBalance === null ? "Belum terbaca" : rp(currentBalance)}
                  </dd>
                  <dd className="text-xs text-muted-foreground tabular-nums">{balanceAge}</dd>
                  {bal && bal.unpaidHold.count > 0 ? (
                    <dd className="text-xs font-medium text-warn">
                      <Link to="/kiriman" search={{ tab: "menunggu-saldo" } as never} className="underline underline-offset-2 hover:text-slate-950">
                        {bal.unpaidHold.count} kiriman menunggu saldo
                      </Link>
                    </dd>
                  ) : bal && bal.reserve > 0 && bal.safeBalance !== null ? (
                    <dd className="text-xs text-muted-foreground tabular-nums">Saldo aman {rp(bal.safeBalance)}</dd>
                  ) : null}
                  {balRead?.balance_note ? <dd className="text-xs text-muted-foreground">{balRead.balance_note}</dd> : null}
                  {balErr ? <dd role="alert" className="text-xs text-danger">{balErr}</dd> : null}
                  <div className="pt-0.5">
                    <Button type="button" variant="outline" size="sm" onClick={checkBalance} disabled={checkingBal || w.demo}>
                      <RefreshCwIcon aria-hidden className={checkingBal ? "animate-spin" : ""} />
                      {checkingBal ? "Memeriksa…" : "Cek Saldo"}
                    </Button>
                  </div>
                </div>
              ) : null}
              <div className="flex flex-col gap-1.5 px-4 py-3.5 md:px-5">
                <dt className="text-xs text-muted-foreground">Langkah berikutnya</dt>
                <dd className="text-sm leading-snug font-medium text-slate-900">{nextStep}</dd>
                {connected ? (
                  <div className="pt-0.5">
                    <a href={webUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline md:min-h-0">
                      Buka Seller Web Mengantar <ExternalLinkIcon aria-hidden className="size-3" />
                    </a>
                  </div>
                ) : null}
              </div>
            </dl>
            <dl className="grid divide-y divide-slate-100 border-t border-slate-100 bg-slate-50/50 text-xs sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 md:px-5">
                <dt className="text-muted-foreground">{data.partnerWebhook ? "Kabar status terakhir" : "Kabar webhook terakhir"}</dt>
                <dd className="font-medium text-slate-700 tabular-nums">
                  {fmt(data.lastEventAt)} · {data.partnerWebhook ? "Otomatis lewat GeraiExpress" : data.hasSecret ? "Secret tersimpan" : "Opsional"}
                </dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 md:px-5">
                <dt className="text-muted-foreground">Pemeriksaan berkala terakhir</dt>
                <dd className="font-medium text-slate-700 tabular-nums">
                  {fmt(data.lastPolledAt)} · {data.webhookState === "active" ? "Rekonsiliasi harian" : "Tiap jam"}
                </dd>
              </div>
            </dl>
            {data.verification && (data.verification.kycStatus === "rejected" || data.verification.active === false) ? (
              <div className="border-t border-slate-100 px-4 py-3 md:px-5">
                <FormAlert tone="danger">
                  {data.verification.active === false
                    ? RESTRICTED_HELP
                    : "Mengantar menolak verifikasi akun. Alasan dan langkah berikutnya ada di akun Mengantar Anda."}
                </FormAlert>
              </div>
            ) : null}
            {data.receiverScore ? (
              <ReceiverScoreLine
                state={data.receiverScore}
                disabled={Boolean(w.demo)}
                onRetried={() => setData((cur) => {
                  const next = cur && { ...cur, receiverScore: "unknown" as const }
                  if (next) writeSettingsCache(cacheKey, next)
                  return next
                })}
              />
            ) : null}
            {returnsElsewhere ? (
              <div className="border-t border-slate-100 px-4 py-3 md:px-5">
                <ReturnAddressWarning disabled={Boolean(w.demo)} />
              </div>
            ) : null}
            {pollNote ? (
              <div className="border-t border-slate-100 px-4 py-3 md:px-5">
                <FormAlert tone={pollNote.tone}>{pollNote.text}</FormAlert>
              </div>
            ) : null}
          </SectionCard>

          {data.correction ? (
            <CorrectionForm<Settings>
              field={data.correction.field}
              phone={data.correction.phone}
              email={data.sellerEmail ?? ""}
              disabled={Boolean(w.demo)}
              onSaved={(next) => {
                gen.current++
                writeSettingsCache(cacheKey, next)
                setData(next)
                refreshCounterStatus()
                void router.invalidate()
              }}
            />
          ) : null}

          {canByok && data.onboardingState === "byok_connected" && !keyChange ? (
            <SectionCard
              icon={KeyRoundIcon} title="API Key Mengantar"
              description="Tersimpan terenkripsi. Mengganti API key yang masih aktif perlu kode verifikasi dari email Anda."
              action={
                <Button type="button" variant="outline" size="sm" onClick={startChange} disabled={startingChange || w.demo}>
                  <KeyRoundIcon aria-hidden />
                  {startingChange ? "Memeriksa…" : "Ubah API Key"}
                </Button>
              }
            >
              <div className="flex flex-col gap-3">
                <SavedRow label="API Key" value={`Tersimpan${data.keyVersion ? ` · Kunci v${data.keyVersion}` : ""}`} />
                {byokErr ? <FormAlert tone="danger">{byokErr}</FormAlert> : null}
                {byokDone ? <FormAlert tone="safe">API Key Mengantar tersimpan. Gerai siap cek ongkir dan terbitkan resi.</FormAlert> : null}
              </div>
            </SectionCard>
          ) : data.onboardingState === "connected" ? (
            <SectionCard
              icon={KeyRoundIcon} title="API Key Mengantar"
              description="Dibuat dan dipasang otomatis saat gerai terdaftar. Tersimpan terenkripsi, jadi Anda tidak perlu mengisinya."
              action={
                data.canSyncKey ? (
                  <Button type="button" variant="outline" size="sm" onClick={syncKey} disabled={syncingKey || w.demo}>
                    <KeyRoundIcon aria-hidden />
                    {syncingKey ? "Menyinkronkan…" : "Sinkronkan API Key"}
                  </Button>
                ) : null
              }
            >
              <div className="flex flex-col gap-3">
                <SavedRow label="API Key" value={`Tersimpan otomatis${data.keyVersion ? ` · Kunci v${data.keyVersion}` : ""}`} />
                {data.canSyncKey ? (
                  <p className="text-xs text-muted-foreground">
                    Pakai Sinkronkan API Key hanya bila Anda mengganti (Regenerate) API Key di Seller Web Mengantar dan pengiriman dari GeraiExpress ditolak.
                  </p>
                ) : null}
                {syncKeyNote ? <FormAlert tone={syncKeyNote.tone}>{syncKeyNote.text}</FormAlert> : null}
              </div>
            </SectionCard>
          ) : canByok ? (
            <SectionCard
              id="api-key"
              icon={KeyRoundIcon}
              title={keyChange ? "Ganti API Key Mengantar" : "Hubungkan Akun Mengantar"}
              description={
                keyChange?.otpId
                  ? `Kode verifikasi sudah dikirim ke ${keyChange.email}. Masukkan kode itu bersama API key baru.`
                  : keyChange
                    ? "API key lama sudah ditolak Mengantar, jadi tidak perlu kode verifikasi. Tempel API key terbaru."
                    : data.onboardingState === "existing_account_required"
                      ? "Email Anda sudah terdaftar di Mengantar. Ambil API Key dari akun Mengantar Anda, lalu tempel di sini agar gerai bisa cek ongkir dan menerbitkan resi."
                      : data.correction
                        ? "Sudah punya akun Mengantar sendiri? Tempel API Key-nya di sini, tanpa mendaftar ulang."
                        : data.connectWait && data.connectWait !== "retrying" && data.connectWait !== "daily_limit"
                          ? "Akun Mengantar gerai belum terhubung. Punya akun Mengantar sendiri? Tempel API Key-nya di sini."
                          : "Akun Mengantar gerai sedang dibuat otomatis. Punya akun Mengantar sendiri? Tempel API Key-nya di sini."
              }
            >
              <form onSubmit={connectByok} noValidate className="flex flex-col gap-4">
                {!keyChange && data.onboardingState === "existing_account_required" ? <KeyTutorial sellerWebUrl={webUrl} email={data.sellerEmail ?? w.user.email} /> : null}
                <TextField
                  label={keyChange ? "API Key baru" : "API Key Mengantar"}
                  name="apiKey"
                  type="password"
                  value={byokKey}
                  onChange={setByokKey}
                  autoComplete="off"
                  maxLength={128}
                  required
                  error={byokErr}
                  hint="Salin dari Mengantar › Pengaturan › Integrasi, tab API Key. Kami memeriksanya ke Mengantar sebelum menyimpan."
                />
                {keyChange?.otpId ? (
                  <div className="flex flex-col gap-2">
                    <TextField label="Kode verifikasi (6 digit)" name="code" value={keyCode} onChange={setKeyCode} inputMode="numeric" autoComplete="one-time-code" maxLength={6} otp required error={keyCodeErr} />
                    <Button type="button" variant="link" size="sm" className="self-start px-0" onClick={() => { setKeyCode(""); void startChange() }} disabled={startingChange || byokSaving}>
                      {startingChange ? "Mengirim…" : "Kirim ulang kode"}
                    </Button>
                  </div>
                ) : keyCodeErr ? (
                  <FormAlert tone="danger">{keyCodeErr}</FormAlert>
                ) : null}
                <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                  {keyChange ? (
                    <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={cancelChange} disabled={byokSaving}>
                      Batal
                    </Button>
                  ) : null}
                  <Button type="submit" className="w-full sm:w-auto" disabled={byokSaving || byokKey.trim().length < 8 || Boolean(keyChange?.otpId && !/^\d{6}$/.test(keyCode.trim()))}>
                    {byokSaving ? "Memeriksa ke Mengantar…" : keyChange ? "Simpan API Key Baru" : "Hubungkan Akun"}
                  </Button>
                </div>
              </form>
            </SectionCard>
          ) : null}

          {connected ? (
            <SectionCard
              id="portal-mengantar"
              icon={WalletIcon}
              title="Masuk Seller Web Mengantar & Saldo"
              description="Top-up saldo ongkir, pencairan COD, rekening bank, dan integrasi dikelola langsung di Seller Web Mengantar."
              action={
                <AnchorButton variant="outline" size="sm" href={webUrl} target="_blank" rel="noopener noreferrer" className="shrink-0">
                  Buka Mengantar <ExternalLinkIcon aria-hidden />
                </AnchorButton>
              }
            >
              <div className="flex flex-col gap-2 text-sm text-slate-700">
                <p>
                  Masuk menggunakan email{" "}
                  {data.sellerEmail ? <strong className="font-semibold text-slate-950">{data.sellerEmail}</strong> : "akun Mengantar gerai Anda"}.
                </p>
                {data.onboardingState === "connected" ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    <strong className="font-medium text-slate-800">Masuk pertama kali:</strong> Karena akun dibuat otomatis lewat GeraiExpress tanpa kata sandi awal, klik{" "}
                    <strong className="font-medium text-slate-800">Lupa Password</strong> di halaman masuk Mengantar lalu masukkan email di atas. Tautan reset berlaku ±30 menit (maks. 3 kali per jam); buat kata sandi minimal 8 karakter dengan huruf besar, huruf kecil, dan angka. Setelah selesai, email Anda otomatis terverifikasi. Untuk mencairkan saldo COD, pastikan nomor HP{data.sellerPhone ? <> yang didaftarkan (<strong className="font-medium text-slate-800">{data.sellerPhone}</strong>)</> : null} juga terverifikasi di Mengantar.
                  </p>
                ) : null}
              </div>
            </SectionCard>
          ) : null}

          {data.webhookUrl && !data.partnerWebhook && data.onboardingState !== "provider_restricted" ? (
            <SectionCard
              id="webhook-mengantar"
              icon={WebhookIcon}
              title="Opsi Lanjutan: Webhook Real-Time Mengantar (Opsional)"
              description="Tidak wajib diatur — status kiriman sudah diperbarui otomatis tiap jam. Buka hanya jika fitur Webhook sudah aktif di akun Mengantar Anda."
              action={
                data.webhookState !== "active" && data.webhookState !== "secret_mismatch" && data.webhookState !== "paused" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    aria-expanded={showWebhookForm}
                    onClick={() => setWebhookExpanded((v) => !v)}
                  >
                    {showWebhookForm ? "Tutup" : "Atur Webhook"}
                    <ChevronDownIcon aria-hidden className={`transition-transform ${showWebhookForm ? "rotate-180" : ""}`} />
                  </Button>
                ) : null
              }
            >
              {showWebhookForm ? (
                <form onSubmit={save} noValidate className="flex flex-col gap-5">
                  <div className="flex gap-2.5 rounded-lg border border-primary/20 bg-brand-tint/60 p-3.5 text-xs leading-relaxed text-slate-900">
                    <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div className="flex flex-col gap-1.5">
                      <p>
                        <strong className="font-semibold">Menu Webhook belum muncul di Mengantar?</strong> Saat ini, Mengantar mengaktifkan fitur Webhook secara bertahap per akun dan tidak menyediakan pemasangan otomatis. Anda cukup pakai sinkron otomatis bawaan GeraiExpress — atau minta CS Mengantar mengaktifkan Webhook bila ingin kabar langsung.
                      </p>
                      <p>
                        <strong className="font-semibold">Untuk apa Webhook Secret?</strong> Setelah Anda menempelkan <strong>URL webhook gerai</strong> di bawah ke Mengantar lalu menyimpannya (pakai kode verifikasi), Mengantar otomatis membuat <strong>Webhook Secret</strong>. Secret ini dipakai GeraiExpress memeriksa tanda tangan keamanan agar kabar status benar-benar berasal dari Mengantar.
                      </p>
                    </div>
                  </div>

                  <ol className="flex flex-col gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm">
                    {[
                      "Buka Mengantar › Pengaturan › Integrasi, tab Webhook.",
                      "Tempel URL webhook gerai di bawah ke kolom Webhook URL di Mengantar, lalu simpan dengan kode verifikasi.",
                      "Salin Webhook Secret yang otomatis dibuat Mengantar setelah URL disimpan, lalu tempel di formulir ini.",
                    ].map((t, i) => (
                      <li key={t} className="flex gap-2.5">
                        <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-white text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                          {i + 1}
                        </span>
                        <span>{t}</span>
                      </li>
                    ))}
                  </ol>

                  <div className="flex flex-col gap-1.5">
                    <CopyField label="URL webhook gerai (pasang di Mengantar)" value={data.webhookUrl} copyLabel="Salin URL" />
                    <p className="text-xs text-muted-foreground">Rahasiakan URL ini; jangan bagikan ke pihak lain.</p>
                  </div>

                  {data.hasSecret && !secretEditing && data.webhookState !== "secret_mismatch" ? (
                    <SavedRow
                      label="Webhook Secret"
                      value="Tersimpan"
                      action={
                        <Button type="button" variant="outline" size="sm" onClick={() => setSecretEditing(true)} disabled={w.demo}>
                          Ganti
                        </Button>
                      }
                    />
                  ) : (
                    <TextField
                      label="Webhook Secret (dibuat otomatis oleh Mengantar)"
                      name="secret"
                      type="password"
                      value={secret}
                      onChange={setSecret}
                      autoComplete="off"
                      maxLength={200}
                      required
                      error={fieldError}
                      hint={
                        data.hasSecret
                          ? "Isi hanya jika Anda mengganti API Key di Mengantar (mengganti API Key otomatis mengganti Webhook Secret)."
                          : "Muncul di Mengantar tepat setelah Anda pertama kali menyimpan URL webhook gerai di atas."
                      }
                    />
                  )}
                  {saved ? <FormAlert tone="safe">Webhook Secret tersimpan. Status berubah menjadi Webhook aktif setelah kabar pertama dari Mengantar diterima.</FormAlert> : null}
                  {!data.hasSecret || secretEditing || data.webhookState === "secret_mismatch" ? (
                    <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                      {secretEditing ? (
                        <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => { setSecretEditing(false); setSecret(""); setFieldError(undefined) }} disabled={saving}>
                          Batal
                        </Button>
                      ) : null}
                      <Button type="submit" className="w-full sm:w-auto" disabled={saving || secret.trim().length === 0}>
                        {saving ? "Menyimpan…" : "Simpan secret"}
                      </Button>
                    </div>
                  ) : null}
                </form>
              ) : (
                <p className="text-xs text-muted-foreground">Status kiriman Anda sudah sinkron otomatis setiap jam tanpa pengaturan tambahan.</p>
              )}
            </SectionCard>
          ) : !canByok && !data.partnerWebhook && data.onboardingState !== "provider_restricted" ? (
            <FormAlert tone="warn">Gerai belum terhubung ke Mengantar. Pengaturan webhook tersedia setelah akun Mengantar aktif.</FormAlert>
          ) : null}
        </>
      ) : null}
    </SettingsLayout>
  )
}

/** A saved value shown as saved (TASK-740): label, state and an optional action, never an empty-looking field. */
function SavedRow({ label, value, action }: { label: string; value: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <CheckCircle2Icon aria-hidden className="size-4 shrink-0 text-safe" />
        <div className="flex min-w-0 flex-col">
          <span className="text-xs text-muted-foreground">{label}</span>
          <span className="truncate text-sm font-medium text-slate-950">
            {value} <span aria-hidden className="font-mono tracking-widest text-slate-400 max-sm:hidden">••••••••</span>
          </span>
        </div>
      </div>
      {action}
    </div>
  )
}

/** Where a seller finds their Mengantar API key (TASK-740). */
function KeyTutorial({ sellerWebUrl, email }: { sellerWebUrl: string; email: string }) {
  const steps = [
    <>Masuk ke Seller Web Mengantar dengan email <strong className="font-semibold break-all">{email}</strong>. Lupa kata sandi? Pakai <strong>Lupa Password</strong> di halaman masuk.</>,
    <>Pastikan email dan nomor HP akun Mengantar sudah terverifikasi. Tanpa itu, menu API Key belum aktif.</>,
    <>Buka <strong>Pengaturan › Integrasi</strong>, tab <strong>API Key</strong>, lalu salin API key (buat dulu bila belum ada).</>,
    <>Tempel di kolom di bawah, lalu tekan <strong>Hubungkan Akun</strong>.</>,
  ]
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-950">Cara mengambil API Key</p>
        <AnchorButton variant="outline" size="sm" href={sellerWebUrl} target="_blank" rel="noopener noreferrer">
          Buka Mengantar <ExternalLinkIcon aria-hidden />
        </AnchorButton>
      </div>
      <ol className="flex flex-col gap-2.5 text-sm">
        {steps.map((t, i) => (
          <li key={i} className="flex gap-2.5">
            <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-white text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
              {i + 1}
            </span>
            <span>{t}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
