import { CourierLogo } from "@shared/components/admin/courier-logo"
import { DataTableShell, type Column } from "@shared/components/admin/data-table"
import { EmptyState, ErrorState, LoadingState, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { Field, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { toast } from "@shared/components/ui/sonner"
import { Textarea } from "@shared/components/ui/textarea"
import { Grid3x3Icon, PercentIcon, Settings2Icon } from "lucide-react"
import { useState, type FormEvent } from "react"
import { formatDate, RecheckButton, ReloadFailed } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { api, ApiError } from "../../lib/api"
import { bpsText } from "../../lib/discount"
import { useApi } from "../../lib/use-api"
import { CourierBandDialog, RuleDialog } from "./policy-dialogs"
import { type Band, type BaseRow, type CourierPolicyRow, type PolicyData, RECENT_MS, isCustomBand, rangeText, bandText, toBps, toPctInput, totpRedirect } from "./types"

export function Policy() {
  const { data, error, loading, reload } = useApi<PolicyData>("/tarif/kebijakan")
  const [editBandCourier, setEditBandCourier] = useState<CourierPolicyRow | null>(null)
  const [editMasterCourier, setEditMasterCourier] = useState<CourierPolicyRow | null>(null)

  if (loading) return <LoadingState />
  if (!data) return <ErrorState message={error ?? "Gagal memuat Aturan Diskon."} onRetry={reload} />

  const custom = data.couriers.filter((c) => c.schedule && isCustomBand(c, data.platform))
  const cols: Array<Column<CourierPolicyRow>> = [
    {
      key: "courier",
      header: "Ekspedisi",
      cell: (c) => (
        <div className="flex items-center gap-2.5">
          <CourierLogo code={c.courierCode} name={c.name} decorative />
          <div className="min-w-0">
            <div className="font-medium text-slate-950">{c.name}</div>
            {c.schedule?.extraPromoNote ? <div className="max-w-48 text-xs whitespace-normal text-muted-foreground">{c.schedule.extraPromoNote}</div> : null}
            <div className="max-w-44 whitespace-normal"><BandState courier={c} platform={data.platform} /></div>
          </div>
        </div>
      ),
    },
    {
      key: "master",
      header: "Diskon Mengantar",
      align: "right",
      cell: (c) =>
        c.schedule ? (
          <span className="whitespace-nowrap font-medium text-slate-950">
            {bpsText(c.schedule.masterDiscountBps)}
            {c.schedule.extraPromoBps > 0 ? <span className="ml-1 text-xs font-medium text-primary">+{bpsText(c.schedule.extraPromoBps)}*</span> : null}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "margin",
      header: "Margin GeraiExpress",
      align: "right",
      wide: true,
      cell: (c) => (c.schedule ? <span className="font-medium text-primary">{bpsText(c.schedule.platformMarginBps)}</span> : "—"),
    },
    {
      key: "target",
      header: "Diskon Gerai",
      align: "right",
      cell: (c) => (c.schedule ? <span className="font-semibold text-safe">{bpsText(c.schedule.targetGeraiBps)}</span> : "—"),
    },
    {
      key: "act",
      header: "Aksi",
      align: "right",
      cell: (c) => (
        <div className="flex justify-end gap-1">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditMasterCourier(c)}>
            Ubah
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditBandCourier(c)}>
            Batas
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <ReloadFailed error={error} onRetry={reload} />
      <SectionCard
        icon={Grid3x3Icon} title="Aturan per Ekspedisi"
        description="Ubah satu kali di sini: diskon awal gerai baru dan batas tertinggi langsung ikut. Diskon gerai yang sudah berjalan tidak berubah."
        action={
          custom.length > 0 ? (
            <ReasonAction
              label="Kembalikan Semua ke Aturan"
              confirmLabel="Kembalikan Semua"
              variant="outline"
              path="/tarif/kebijakan/terapkan-standar"
              onDone={reload}
              hint={`Batas khusus ${custom.map((c) => c.name).join(", ")} dihapus dan kembali mengikuti Diskon Gerai di tabel ini. Diskon gerai yang sudah berjalan tidak berubah.`}
            />
          ) : undefined
        }
        flush
      >
        <DataTableShell
          bare
          caption="Aturan diskon per ekspedisi"
          columns={cols}
          rows={data.couriers}
          rowKey={(c) => c.courierCode}
          mobile={(c) => (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CourierLogo code={c.courierCode} name={c.name} decorative />
                    <span className="font-medium text-slate-950">{c.name}</span>
                  </div>
                  <div className="flex gap-1.5">
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditMasterCourier(c)}>Ubah</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditBandCourier(c)}>Batas</Button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs tabular-nums">
                  <div>
                    <div className="text-muted-foreground">Mengantar</div>
                    <div className="font-medium">{c.schedule ? `${bpsText(c.schedule.masterDiscountBps)}${c.schedule.extraPromoBps ? ` +${bpsText(c.schedule.extraPromoBps)}*` : ""}` : "—"}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Margin</div>
                    <div className="font-medium text-primary">{c.schedule ? bpsText(c.schedule.platformMarginBps) : "—"}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Diskon Gerai</div>
                    <div className="font-semibold text-safe">{c.schedule ? bpsText(c.schedule.targetGeraiBps) : "—"}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <BandState courier={c} platform={data.platform} />
                </div>
              </div>
          )}
        />
      </SectionCard>

      <BaseDiscounts data={data} onChecked={reload} />

      <SectionCard icon={Settings2Icon} title="Batas Umum & Waktu Penerapan" description="Minimum berlaku untuk semua ekspedisi kecuali yang memakai batas khusus. Awal dan maksimum hanya untuk ekspedisi yang belum punya aturan. Waktu penerapan: lama Mengantar biasanya memasang diskon.">
        <PlatformBandForm platform={data.platform} onSaved={reload} />
      </SectionCard>

      {editBandCourier ? (
        <CourierBandDialog
          courier={editBandCourier}
          platform={data.platform}
          onClose={() => setEditBandCourier(null)}
          onSaved={() => {
            setEditBandCourier(null)
            reload()
          }}
        />
      ) : null}

      {editMasterCourier ? (
        <RuleDialog
          courier={editMasterCourier}
          platform={data.platform}
          onClose={() => setEditMasterCourier(null)}
          onSaved={() => {
            setEditMasterCourier(null)
            reload()
          }}
        />
      ) : null}
    </div>
  )
}

/** The lowest discount of a courier that follows the rule, or the band someone set by hand. */
function BandState({ courier, platform }: { courier: CourierPolicyRow; platform: Band }) {
  if (courier.schedule && !isCustomBand(courier, platform)) return <span className="text-xs text-muted-foreground tabular-nums">Minimum {bpsText((courier.band ?? platform).minBps)}</span>
  return (
    <div className="flex flex-col items-start gap-1 text-xs tabular-nums">
      <StatusBadge tone={courier.schedule ? "warn" : "muted"}>{courier.band ? "Batas khusus" : "Batas umum"}</StatusBadge>
      <span>{bandText(courier.band ?? platform)}</span>
    </div>
  )
}

type BaseLine = BaseRow & { courierCode: string; courierName: string; targetBps: number | null }

/**
 * `Diskon Dasar Mengantar` (TASK-739): the discount a regular Mengantar seller gets per service, read daily from
 * Mengantar's public estimate, next to the partner target. Reference only: nothing here changes a gerai or a default.
 */
function BaseDiscounts({ data, onChecked }: { data: PolicyData; onChecked: () => void }) {
  // "Recent" is measured from the last check, not the clock (render stays pure).
  const now = data.baseObservedAt ?? 0
  const rows: BaseLine[] = data.couriers.flatMap((c) =>
    c.base.map((b) => ({ ...b, courierCode: c.courierCode, courierName: c.name, targetBps: b.serviceClass === "cargo" ? null : (c.schedule?.targetGeraiBps ?? null) })),
  )
  const value = (b: BaseLine) => (b.minBps === undefined || b.maxBps === undefined ? "—" : rangeText(b.minBps, b.maxBps))
  const changed = (b: BaseLine) =>
    b.changedAt && now - b.changedAt < RECENT_MS ? (
      <StatusBadge tone="warn" className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal">
        Berubah {formatDate(b.changedAt)}
        {b.prevMinBps !== null && b.prevMinBps !== undefined && b.prevMaxBps !== null && b.prevMaxBps !== undefined ? ` (dari ${rangeText(b.prevMinBps, b.prevMaxBps)})` : ""}
      </StatusBadge>
    ) : null
  const cols: Array<Column<BaseLine>> = [
    {
      key: "svc",
      header: "Layanan",
      cell: (b) => (
        <div className="flex items-center gap-2.5">
          <CourierLogo code={b.courierCode} name={b.courierName} decorative />
          <span className="font-medium text-slate-950">{b.name}</span>
        </div>
      ),
    },
    { key: "base", header: "Seller biasa", align: "right", cell: (b) => <span className="whitespace-nowrap font-medium tabular-nums">{value(b)}</span> },
    { key: "target", header: "Diskon Gerai", align: "right", cell: (b) => <span className="whitespace-nowrap tabular-nums text-safe">{b.targetBps === null ? "—" : bpsText(b.targetBps)}</span> },
    // The column is there only while a service changed; a column of dashes says nothing.
    ...(rows.some((b) => changed(b)) ? [{ key: "chg", header: "Perubahan", wrap: true, cell: (b: BaseLine) => changed(b) ?? <span className="text-muted-foreground">—</span> }] : []),
  ]
  return (
    <SectionCard
      icon={PercentIcon} title="Pembanding: Diskon Seller Biasa"
      description={`Diskon yang didapat seller Mengantar tanpa GeraiExpress, dibaca tiap hari pukul 02.00 WIB. Tidak mengubah aturan.${data.baseObservedAt ? ` Terakhir dicek ${formatDate(data.baseObservedAt)}.` : ""}`}
      action={
        <RecheckButton
          label="Cek Sekarang"
          path="/tarif/kebijakan/dasar-mengantar"
          onDone={onChecked}
          done={(d) => {
            const r = d as { services: number; changed: string[] }
            return r.changed.length ? `${r.changed.length} layanan berubah: ${r.changed.join("; ")}` : `${r.services} layanan dicek, tidak ada perubahan.`
          }}
        />
      }
      flush
    >
      <DataTableShell
        bare
        caption="Diskon seller biasa per layanan"
        columns={cols}
        rows={data.baseObservedAt ? rows : []}
        empty={<EmptyState icon={PercentIcon} title="Belum pernah dicek" body="Tekan Cek Sekarang untuk membacanya dari Mengantar." />}
        rowKey={(b) => b.serviceCode}
        mobile={(b) => (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2.5">
              <CourierLogo code={b.courierCode} name={b.courierName} decorative />
              <span className="font-medium text-slate-950">{b.name}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
              <span>Seller biasa <strong className="text-slate-950">{value(b)}</strong></span>
              <span>Diskon Gerai <strong className="text-safe">{b.targetBps === null ? "—" : bpsText(b.targetBps)}</strong></span>
            </div>
            {changed(b)}
          </div>
        )}
      />
    </SectionCard>
  )
}

function PlatformBandForm({ platform, onSaved }: { platform: Band & { applySlaMinutes: number }; onSaved: () => void }) {
  const [min, setMin] = useState(toPctInput(platform.minBps))
  const [def, setDef] = useState(toPctInput(platform.defaultBps))
  const [max, setMax] = useState(toPctInput(platform.maxBps))
  const [sla, setSla] = useState(String(platform.applySlaMinutes))
  const [reason, setReason] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    const minBps = toBps(min)
    const defaultBps = toBps(def)
    const maxBps = toBps(max)
    const applySlaMinutes = sla.trim() === "" ? Number.NaN : Number(sla)
    if (!Number.isFinite(minBps) || !Number.isFinite(defaultBps) || !Number.isFinite(maxBps) || !Number.isInteger(applySlaMinutes)) {
      setErr("Isi semua kolom persentase dan waktu penerapan dengan angka yang valid.")
      return
    }
    setPending(true)
    setErr(null)
    try {
      await api("/tarif/kebijakan/platform", {
        body: { band: { minBps, defaultBps, maxBps }, applySlaMinutes, reason },
      })
      setReason("")
      toast.success("Batas umum tersimpan.")
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal menyimpan batas umum.")
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4" noValidate>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(11rem,100%),1fr))] gap-4">
        <Field>
          <FieldLabel htmlFor="pol-min">Minimum (%)</FieldLabel>
          <Input id="pol-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} className="tabular-nums" />
        </Field>
        <Field>
          <FieldLabel htmlFor="pol-def">Awal gerai baru (%)</FieldLabel>
          <Input id="pol-def" inputMode="decimal" value={def} onChange={(e) => setDef(e.target.value)} className="tabular-nums" />
        </Field>
        <Field>
          <FieldLabel htmlFor="pol-max">Maksimum (%)</FieldLabel>
          <Input id="pol-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} className="tabular-nums" />
        </Field>
        <Field>
          <FieldLabel htmlFor="pol-sla">Waktu penerapan (menit)</FieldLabel>
          <Input id="pol-sla" inputMode="numeric" value={sla} onChange={(e) => setSla(e.target.value)} className="tabular-nums" />
        </Field>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field className="flex-1">
          <FieldLabel htmlFor="pol-reason">Alasan perubahan (min. 5 karakter, dicatat di log audit)</FieldLabel>
          <Textarea id="pol-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="Contoh: Mengantar kini menerapkan dalam 30 menit" />
        </Field>
        <Button type="submit" disabled={pending || reason.trim().length < 5}>
          {pending ? "Menyimpan…" : "Simpan Batas Umum"}
        </Button>
      </div>
      {err ? <FieldError>{err}</FieldError> : null}
    </form>
  )
}
