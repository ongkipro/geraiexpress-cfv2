import { CheckCircle2Icon, ExternalLinkIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { AnchorButton } from "../../../components/admin/link-button"
import { FormAlert } from "../../../components/auth/auth-card"
import { Button } from "../../../components/ui/button"
import { api, ApiError } from "../../../lib/api"
import { type ScoreAccess, SCORE_LABEL } from "./types"

/** Returns go to another address: the owner brings them back here, confirmed in place (ADR-0005). */
export function ReturnAddressWarning({ disabled }: { disabled: boolean }) {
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
export function ReceiverScoreLine({ state, disabled, onRetried }: { state: ScoreAccess; disabled: boolean; onRetried: () => void }) {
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

/** A saved value shown as saved (TASK-740): label, state and an optional action, never an empty-looking field. */
export function SavedRow({ label, value, action }: { label: string; value: string; action?: ReactNode }) {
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
export function KeyTutorial({ sellerWebUrl, email }: { sellerWebUrl: string; email: string }) {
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
