import { CourierLogo } from "@shared/components/admin/courier-logo"
import { DataTableShell, type Column } from "@shared/components/admin/data-table"
import { ErrorState, LoadingState, SectionCard, StatusBadge } from "@shared/components/admin/page"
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
import { CourierBandDialog, MasterScheduleDialog } from "./policy-dialogs"
import { type Band, type BaseRow, type CourierPolicyRow, type PolicyData, RECENT_MS, rangeText, bandText, toBps, toPctInput, totpRedirect } from "./types"

export function Policy() {
  const { data, error, loading, reload } = useApi<PolicyData>("/tarif/kebijakan")
  const [editBandCourier, setEditBandCourier] = useState<CourierPolicyRow | null>(null)
  const [editMasterCourier, setEditMasterCourier] = useState<CourierPolicyRow | null>(null)

  if (loading) return <LoadingState />
  if (!data) return <ErrorState message={error ?? "Gagal memuat kebijakan diskon."} onRetry={reload} />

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
            <div className="max-w-48 text-xs whitespace-normal text-muted-foreground tabular-nums @[56rem]:hidden">{bandText(c.band ?? data.platform)}{c.band ? " · khusus kurir" : ""}</div>
          </div>
        </div>
      ),
    },
    {
      key: "master",
      header: "Master",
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
      header: "Margin",
      align: "right",
      cell: (c) => (c.schedule ? <span className="font-medium text-primary">{bpsText(c.schedule.platformMarginBps)}</span> : "—"),
    },
    {
      key: "target",
      header: "Target Gerai",
      align: "right",
      cell: (c) => (c.schedule ? <span className="font-semibold text-safe">{bpsText(c.schedule.targetGeraiBps)}</span> : "—"),
    },
    {
      key: "band",
      header: "Batas Aktif",
      wrap: true,
      wide: true,
      cell: (c) => {
        const eff = c.band ?? data.platform
        return (
          <div className="flex flex-col items-start gap-1 tabular-nums">
            <span className="whitespace-nowrap text-sm font-medium">Min {bpsText(eff.minBps)} · Maks {bpsText(eff.maxBps)}</span>
            <span className="flex items-center gap-1.5 whitespace-nowrap text-sm font-medium">
              Default {bpsText(eff.defaultBps)}
              <StatusBadge tone={c.band ? "safe" : "muted"}>{c.band ? "Khusus kurir" : "Default platform"}</StatusBadge>
            </span>
          </div>
        )
      },
    },
    {
      key: "act",
      header: "Aksi",
      align: "right",
      cell: (c) => (
        <div className="flex flex-wrap justify-end gap-1">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditBandCourier(c)}>
            Ubah Batas
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditMasterCourier(c)}>
            Ubah Master
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <ReloadFailed error={error} onRetry={reload} />
      <SectionCard
        icon={Grid3x3Icon} title="Matriks Master Partner Mengantar & Batas per Ekspedisi"
        description="Tarif master dari Mengantar dikurangi Margin Platform (5%) menghasilkan Target Diskon Gerai (maks. 25% reguler, 10% Pos). Mengubah batas tidak otomatis menimpa aturan gerai yang sudah berjalan."
        action={
          <ReasonAction
            label="Terapkan Batas Standar Partner"
            confirmLabel="Terapkan ke Semua Ekspedisi"
            variant="outline"
            path="/tarif/kebijakan/terapkan-standar"
            onDone={reload}
            hint="Mengunci batas khusus per ekspedisi ke Target Gerai (Master − Margin: 20%–25% reguler, 10% Pos Indonesia) agar margin 5% platform terlindungi. Aturan gerai lama (seperti akun BYOK) tidak otomatis berubah."
          />
        }
        flush
      >
        <DataTableShell
          bare
          caption="Jadwal diskon master partner dan batas per ekspedisi"
          columns={cols}
          rows={data.couriers}
          rowKey={(c) => c.courierCode}
          mobile={(c) => {
            const eff = c.band ?? data.platform
            return (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2.5">
                  <CourierLogo code={c.courierCode} name={c.name} decorative />
                  <span className="font-medium text-slate-950">{c.name}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs tabular-nums">
                  <div>
                    <div className="text-muted-foreground">Master</div>
                    <div className="font-medium">{c.schedule ? `${bpsText(c.schedule.masterDiscountBps)}${c.schedule.extraPromoBps ? ` +${bpsText(c.schedule.extraPromoBps)}*` : ""}` : "—"}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Margin</div>
                    <div className="font-medium text-primary">{c.schedule ? bpsText(c.schedule.platformMarginBps) : "—"}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Target Gerai</div>
                    <div className="font-semibold text-safe">{c.schedule ? bpsText(c.schedule.targetGeraiBps) : "—"}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <span className="text-muted-foreground">Batas aktif: <strong className="text-slate-900">{bandText(eff)}</strong></span>
                  <StatusBadge tone={c.band ? "safe" : "muted"}>{c.band ? "Khusus kurir" : "Default platform"}</StatusBadge>
                </div>
                <div className="flex gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => setEditBandCourier(c)}>Ubah Batas</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setEditMasterCourier(c)}>Ubah Master</Button>
                </div>
              </div>
            )
          }}
        />
      </SectionCard>

      <BaseDiscounts data={data} onChecked={reload} />

      <SectionCard icon={Settings2Icon} title="Kebijakan Default Platform" description="Berlaku untuk ekspedisi yang belum memiliki batas khusus kurir serta batas waktu verifikasi penerapan Mengantar (SLA).">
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
        <MasterScheduleDialog
          courier={editMasterCourier}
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
    { key: "base", header: "Dasar Mengantar", align: "right", cell: (b) => <span className="whitespace-nowrap font-medium tabular-nums">{value(b)}</span> },
    { key: "target", header: "Target Gerai", align: "right", cell: (b) => <span className="whitespace-nowrap tabular-nums text-safe">{b.targetBps === null ? "—" : bpsText(b.targetBps)}</span> },
    { key: "chg", header: "Perubahan", wrap: true, cell: (b) => changed(b) ?? <span className="text-muted-foreground">—</span> },
  ]
  return (
    <SectionCard
      icon={PercentIcon} title="Diskon Dasar Mengantar"
      description={`Diskon seller biasa per layanan, dibaca otomatis tiap hari pukul 02.00 WIB dari cek ongkir publik Mengantar (tiga rute contoh; rentang berarti berbeda per rute). Hanya pembanding: tidak mengubah diskon gerai atau default. ${data.baseObservedAt ? `Terakhir dicek ${formatDate(data.baseObservedAt)}.` : "Belum pernah dicek."}`}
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
        caption="Diskon dasar Mengantar per layanan"
        columns={cols}
        rows={rows}
        rowKey={(b) => b.serviceCode}
        mobile={(b) => (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2.5">
              <CourierLogo code={b.courierCode} name={b.courierName} decorative />
              <span className="font-medium text-slate-950">{b.name}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
              <span>Dasar Mengantar <strong className="text-slate-950">{value(b)}</strong></span>
              <span>Target Gerai <strong className="text-safe">{b.targetBps === null ? "—" : bpsText(b.targetBps)}</strong></span>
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
      setErr("Isi semua kolom persentase dan SLA dengan angka yang valid.")
      return
    }
    setPending(true)
    setErr(null)
    try {
      await api("/tarif/kebijakan/platform", {
        body: { band: { minBps, defaultBps, maxBps }, applySlaMinutes, reason },
      })
      setReason("")
      toast.success("Kebijakan default platform tersimpan.")
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal menyimpan kebijakan.")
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
          <FieldLabel htmlFor="pol-def">Default gerai baru (%)</FieldLabel>
          <Input id="pol-def" inputMode="decimal" value={def} onChange={(e) => setDef(e.target.value)} className="tabular-nums" />
        </Field>
        <Field>
          <FieldLabel htmlFor="pol-max">Maksimum (%)</FieldLabel>
          <Input id="pol-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} className="tabular-nums" />
        </Field>
        <Field>
          <FieldLabel htmlFor="pol-sla">SLA Mengantar (menit)</FieldLabel>
          <Input id="pol-sla" inputMode="numeric" value={sla} onChange={(e) => setSla(e.target.value)} className="tabular-nums" />
        </Field>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field className="flex-1">
          <FieldLabel htmlFor="pol-reason">Alasan perubahan (min. 5 karakter, dicatat di log audit)</FieldLabel>
          <Textarea id="pol-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="Contoh: Penyesuaian SLA penerapan tim Mengantar" />
        </Field>
        <Button type="submit" disabled={pending || reason.trim().length < 5}>
          {pending ? "Menyimpan…" : "Simpan Default Platform"}
        </Button>
      </div>
      {err ? <FieldError>{err}</FieldError> : null}
    </form>
  )
}
