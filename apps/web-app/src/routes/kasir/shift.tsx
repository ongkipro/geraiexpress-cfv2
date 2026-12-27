import { useCallback, useEffect, useState, type FormEvent } from "react"
import { CheckCircle2Icon, HistoryIcon, WalletIcon } from "lucide-react"
import { DataTableShell } from "../../components/admin/data-table"
import { Button } from "../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { useIsMobile } from "../../hooks/use-mobile"
import { api, ApiError } from "../../lib/api"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { isOwner, refreshCounterStatus, useWorkspace } from "../../shell/workspace"
import { rp } from "./quote-panel"
import { newKey } from "./types"
import { ChoiceGroup, SectionCard, StatusBadge } from "../../components/admin/page"

// `/kasir/shift` (visual 07, spec 03 §4): opening float → live totals → closing count → variance with reason code.
interface Totals { tunaiIn: number; tunaiOut: number; voidTunai: number; codPayoutTunai: number; qris: number; transfer: number; deposit: number; expectedCash: number }
interface Shift { id: string; cashier_user_id: string; opened_at: number; opening_float_idr: number; closed_at: number | null; counted_cash_idr: number | null; variance_idr: number | null; variance_reason_code: string | null; state: string; totals?: Totals }
interface View { shift: Shift | null; totals: Totals | null; shifts: Shift[] }
const REASONS: Array<[string, string]> = [["salah_kembalian", "Salah kembalian"], ["uang_palsu", "Uang palsu"], ["lupa_catat", "Lupa dicatat"], ["pengeluaran_kecil", "Pengeluaran kecil"], ["selisih_lain", "Selisih lain"]]
const digits = (s: string) => Number(s.replace(/\D/g, "") || "0")
const fmtIn = (s: string) => (s.replace(/\D/g, "") ? Number(s.replace(/\D/g, "")).toLocaleString("id-ID") : "")
const time = (ms: number | null) => (ms ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms) : "—")

export function ShiftPage() {
  const w = useWorkspace()
  const isPhone = useIsMobile()
  const [v, setV] = useState<View | null>(null)
  const [history, setHistory] = useState<Shift[]>([])
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    Promise.all([api<View>("/shift"), api<View>("/shifts")])
      .then(([cur, list]) => {
        setError(null)
        setV(cur)
        setHistory(list.shifts.filter((s) => s.state === "closed").slice(0, 10))
      })
      .catch((e) => setError(e instanceof ApiError ? e.body.message : "Shift tidak dapat dimuat."))
  }, [])
  useEffect(load, [load])
  if (error) return <div><PageTitle title="Shift Loket" /><ErrorState message={error} onRetry={load} /></div>
  if (!v) return <div><PageTitle title="Shift Loket" /><LoadingState label="Memuat shift" /></div>
  return (
    <div className="pb-24 md:pb-0">
      <PageTitle title="Shift Loket" description={v.shift ? `Dibuka ${time(v.shift.opened_at)}` : "Buka shift sebelum menerima uang tunai."} />
      {v.shift && v.totals ? <OpenShift key={v.shift.id} shift={v.shift} totals={v.totals} onClosed={load} /> : <OpenForm onOpened={load} />}
      <SectionCard
        id="riwayat"
        icon={HistoryIcon}
        className="mt-5"
        title={isOwner(w) ? "Riwayat shift semua kasir" : "Riwayat shift Anda"}
        description="10 shift terakhir yang sudah ditutup."
        flush
      >
        {isPhone ? (
          history.length === 0 ? (
            <EmptyState
              icon={HistoryIcon}
              title="Belum ada shift yang ditutup"
              body="Ringkasan shift dan selisih kas akan tercatat di sini setelah shift ditutup."
            />
          ) : (
            <ul className="divide-y divide-slate-100" aria-label={isOwner(w) ? "Riwayat shift semua kasir" : "Riwayat shift Anda"}>
              {history.map((s) => (
                <li key={s.id} className="px-4 py-3">
                  <div className="flex flex-col gap-1.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium tabular-nums">{time(s.opened_at)}</span>
                      {s.variance_idr ? (
                        <StatusBadge tone="danger" className="tabular-nums">
                          Selisih {rp(Math.abs(s.variance_idr))} ({s.variance_idr > 0 ? "lebih" : "kurang"})
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="safe">Pas</StatusBadge>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      Ditutup {time(s.closed_at)}{s.counted_cash_idr === null ? "" : ` · Fisik ${rp(s.counted_cash_idr)}`}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : (
          <DataTableShell
            bare
            caption={isOwner(w) ? "Riwayat shift semua kasir" : "Riwayat shift Anda"}
            rows={history}
            rowKey={(s) => s.id}
            empty={
              <EmptyState
                icon={HistoryIcon}
                title="Belum ada shift yang ditutup"
                body="Ringkasan shift dan selisih kas akan tercatat di sini setelah shift ditutup."
              />
            }
            columns={[
              {
                key: "waktu",
                header: "Waktu shift",
                wrap: true,
                cell: (s) => <span className="tabular-nums">{time(s.opened_at)} → {time(s.closed_at)}</span>,
              },
              {
                key: "modal",
                header: "Modal awal",
                align: "right",
                wide: true,
                cell: (s) => rp(s.opening_float_idr),
              },
              {
                key: "fisik",
                header: "Fisik dihitung",
                align: "right",
                cell: (s) => (s.counted_cash_idr === null ? "—" : rp(s.counted_cash_idr)),
              },
              {
                key: "status",
                header: "Hasil",
                align: "right",
                cell: (s) =>
                  s.variance_idr ? (
                    <StatusBadge tone="danger" className="tabular-nums">
                      Selisih {rp(Math.abs(s.variance_idr))} ({s.variance_idr > 0 ? "lebih" : "kurang"})
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone="safe">Pas</StatusBadge>
                  ),
              },
            ]}
          />
        )}
      </SectionCard>
    </div>
  )
}

function OpenForm({ onOpened }: { onOpened: () => void }) {
  const [float, setFloat] = useState("")
  // One key per form: pressing again after a lost answer returns the shift that was opened.
  const [key] = useState(newKey)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await api("/shift/open", { body: { openingFloatIdr: digits(float) }, idempotencyKey: key })
      refreshCounterStatus()
      onOpened()
    } catch (err) {
      setError(err instanceof ApiError ? err.body.message : "Gagal membuka shift.")
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard id="buka-shift" icon={WalletIcon} title="Buka shift loket" description="Catat uang tunai awal di laci sebelum melayani pembayaran tunai.">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="modal">Modal awal laci</FieldLabel>
          <Input id="modal" inputMode="numeric" value={float} onChange={(e) => setFloat(fmtIn(e.target.value))} placeholder="150.000" className="w-full max-w-52 tabular-nums" />
          {error ? <FieldError>{error}</FieldError> : <FieldDescription>Uang tunai di laci saat shift dimulai.</FieldDescription>}
        </Field>
        <div><Button type="submit" size="lg" disabled={pending}>{pending ? "Membuka…" : "Buka Shift"}</Button></div>
      </form>
    </SectionCard>
  )
}

function OpenShift({ shift, totals, onClosed }: { shift: Shift; totals: Totals; onClosed: () => void }) {
  const [counted, setCounted] = useState("")
  const [key] = useState(newKey)
  const [reason, setReason] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const variance = counted ? digits(counted) - totals.expectedCash : null
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    try {
      const hasVar = variance !== null && variance !== 0
      await api("/shift/close", { body: { countedCashIdr: digits(counted), reasonCode: hasVar ? reason || undefined : undefined, note: hasVar ? note || undefined : undefined }, idempotencyKey: key })
      refreshCounterStatus()
      onClosed()
    } catch (err) {
      setError(err instanceof ApiError ? err.body.message : "Gagal menutup shift.")
    } finally {
      setPending(false)
    }
  }
  const row = (label: string, value: number, strong = false) => (
    <div className={`flex justify-between gap-3 ${strong ? "border-t pt-2 text-base md:text-sm font-semibold" : ""}`}><dt className={strong ? "" : "text-muted-foreground"}>{label}</dt><dd>{rp(value)}</dd></div>
  )
  return (
    <div className="grid gap-4 md:gap-5 lg:grid-cols-2">
      <SectionCard id="laci" icon={WalletIcon} title="Isi laci (langsung)">
        <dl className="flex flex-col gap-2 text-base md:text-sm tabular-nums">
          {row("Modal awal", shift.opening_float_idr)}
          {row("Tunai masuk", totals.tunaiIn)}
          {row("Pembatalan tunai", -totals.voidTunai || 0)}
          {row("Pencairan COD tunai", -totals.codPayoutTunai || 0)}
          {row("Seharusnya di laci", totals.expectedCash, true)}
          <div className="flex justify-between gap-3 pt-2"><dt className="text-xs text-muted-foreground">QRIS tercatat</dt><dd>{rp(totals.qris)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Transfer tercatat</dt><dd>{rp(totals.transfer)}</dd></div>
        </dl>
      </SectionCard>
      <SectionCard id="tutup-shift" icon={CheckCircle2Icon} title="Tutup shift" description="Hitung uang tunai fisik di laci saat shift berakhir.">
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field>
            <FieldLabel htmlFor="hitung">Uang tunai fisik dihitung</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <Input id="hitung" inputMode="numeric" value={counted} onChange={(e) => setCounted(fmtIn(e.target.value))} placeholder={totals.expectedCash.toLocaleString("id-ID")} className="w-full max-w-52 tabular-nums" />
              <Button type="button" variant="outline" onClick={() => setCounted(totals.expectedCash.toLocaleString("id-ID"))}>
                Sesuai laci
              </Button>
            </div>
            {variance !== null ? <FieldDescription className={variance === 0 ? "text-safe" : "text-danger"}>{variance === 0 ? "Pas, tidak ada selisih." : `Selisih ${rp(Math.abs(variance))} (${variance > 0 ? "lebih" : "kurang"})`}</FieldDescription> : <FieldDescription>Ketuk “Sesuai laci” jika jumlah fisik sama persis.</FieldDescription>}
          </Field>
          {variance !== null && variance !== 0 ? (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-base md:text-sm font-medium">Alasan selisih</legend>
                <ChoiceGroup label="Alasan selisih" value={reason || null} onValueChange={setReason} choices={REASONS.map(([id, label]) => ({ value: id, label }))} />
              </fieldset>
              <Field>
                <FieldLabel htmlFor="catatan">Catatan</FieldLabel>
                <Input id="catatan" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Contoh: salah kembalian saat ramai" />
              </Field>
            </>
          ) : null}
          {error ? <p role="alert" className="border-l-4 border-danger py-1 pl-3 text-base md:text-sm font-medium text-danger">{error}</p> : null}
          <div><Button type="submit" size="lg" disabled={pending || !counted}>{pending ? "Menutup…" : "Tutup Shift"}</Button></div>
        </form>
      </SectionCard>
    </div>
  )
}
